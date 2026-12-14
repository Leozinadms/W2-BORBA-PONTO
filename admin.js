import { requireSupabase, isSupabaseConfigured } from "./config.js";
import { escapeHtml, showGlobalMessage } from "./admin-common.js";
import { renderDashboard } from "./dashboard.js";
import { renderOperators } from "./operadores.js";
import { renderWorksites } from "./obras.js";
import { renderDaily, renderPhotos, renderLocations } from "./registros.js";
import { renderReports } from "./relatorios.js";

const viewContainer = document.querySelector("#view-container");
const title = document.querySelector("#page-title");
const viewLabels = {
  overview: "Visão geral", operators: "Operadores", works: "Obras",
  daily: "Registros operacionais", photos: "Registros fotográficos",
  locations: "Localização", reports: "Relatórios", settings: "Configurações"
};
let client;
let currentView = "overview";
let currentUser;
let channel;

async function ensureAdministrator() {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  const session = sessionData.session;
  if (!session) {
    window.location.replace("login.html");
    return false;
  }
  const { data, error } = await client.from("administrators")
    .select("user_id,display_name").eq("user_id", session.user.id).maybeSingle();
  if (error) throw error;
  if (!data) {
    await client.auth.signOut();
    window.location.replace("login.html");
    return false;
  }
  currentUser = { ...session.user, display_name: data.display_name };
  return true;
}

function settingValue(items, key, fallback) {
  const item = items.find((value) => value.setting_key === key);
  return item ? item.setting_value : fallback;
}

async function renderSettings() {
  const [{ data: settings, error: settingsError }, { data: audit, error: auditError }] = await Promise.all([
    client.from("app_settings").select("setting_key,setting_value").order("setting_key"),
    client.from("audit_log").select("id,actor_id,action,entity_name,entity_id,occurred_at").order("occurred_at", { ascending: false }).limit(50)
  ]);
  if (settingsError) throw settingsError;
  if (auditError) throw auditError;
  const items = settings || [];
  const tolerance = settingValue(items, "late_tolerance_minutes", 10);
  const retention = settingValue(items, "photo_retention_days", 0);
  const start = settingValue(items, "default_shift_start", "07:00");
  const lunchStart = settingValue(items, "default_lunch_start", "11:00");
  const lunchEnd = settingValue(items, "default_lunch_end", "12:00");
  const end = settingValue(items, "default_shift_end", "17:00");
  viewContainer.innerHTML = `<div class="view-heading"><div><h2>Configurações</h2><p>Parâmetros operacionais, privacidade e trilha de auditoria.</p></div></div>
    <section class="panel"><div class="panel-header"><div><h3>Parâmetros operacionais</h3><p class="panel-subtitle">A tolerância se aplica à situação diária; os horários individuais são definidos em cada operador.</p></div></div>
      <form id="settings-form"><div class="settings-grid">
        <div><label for="setting-tolerance">Tolerância de atraso (minutos)</label><input id="setting-tolerance" name="late_tolerance_minutes" type="number" min="0" max="180" required value="${escapeHtml(tolerance)}"></div>
        <div><label for="setting-retention">Retenção planejada de fotos (dias; 0 = sem expiração automática)</label><input id="setting-retention" name="photo_retention_days" type="number" min="0" max="3650" required value="${escapeHtml(retention)}"></div>
        <div><label for="setting-start">Horário padrão: início</label><input id="setting-start" name="default_shift_start" type="time" required value="${escapeHtml(start)}"></div>
        <div><label for="setting-lunch-start">Horário padrão: almoço</label><input id="setting-lunch-start" name="default_lunch_start" type="time" required value="${escapeHtml(lunchStart)}"></div>
        <div><label for="setting-lunch-end">Horário padrão: retorno do almoço</label><input id="setting-lunch-end" name="default_lunch_end" type="time" required value="${escapeHtml(lunchEnd)}"></div>
        <div><label for="setting-end">Horário padrão: fim</label><input id="setting-end" name="default_shift_end" type="time" required value="${escapeHtml(end)}"></div>
      </div><button class="button button-primary" style="margin-top:16px" type="submit">Salvar configurações</button><p class="form-message" id="settings-message" role="status"></p></form>
    </section>
    <section class="panel" style="margin-top:16px"><div class="panel-header"><div><h3>Armazenamento privado</h3><p class="panel-subtitle">As fotos não são públicas; o acesso administrativo usa URLs assinadas temporárias.</p></div><button class="button button-outline" id="cleanup-uploads">Limpar uploads incompletos</button></div>
      <div class="note-box">A limpeza manual remove somente uploads temporários expirados. A retenção de fotos concluídas só é aplicada depois de implantar e agendar a Edge Function documentada no README; quando ativada, ela apaga a foto e seu registro após o prazo configurado e audita essa exclusão.</div>
    </section>
    <section class="panel" style="margin-top:16px"><div class="panel-header"><div><h3>Auditoria recente</h3><p class="panel-subtitle">Alterações de cadastros, configurações e recebimento de registros.</p></div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Data e hora</th><th>Ação</th><th>Entidade</th><th>Identificador</th><th>Ator</th></tr></thead><tbody>${(audit || []).map((item) => `<tr><td>${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", dateStyle: "short", timeStyle: "short" }).format(new Date(item.occurred_at))}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.entity_name)}</td><td>${escapeHtml(item.entity_id || "—")}</td><td>${escapeHtml(item.actor_id || "Processo do sistema")}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-state">Nenhuma ação auditada ainda.</td></tr>'}</tbody></table></div>
    </section>`;
  viewContainer.querySelector("#settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = form.querySelector("#settings-message");
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const entries = [
        ["late_tolerance_minutes", Number(form.elements.late_tolerance_minutes.value)],
        ["photo_retention_days", Number(form.elements.photo_retention_days.value)],
        ["default_shift_start", form.elements.default_shift_start.value],
        ["default_lunch_start", form.elements.default_lunch_start.value],
        ["default_lunch_end", form.elements.default_lunch_end.value],
        ["default_shift_end", form.elements.default_shift_end.value]
      ];
      if (form.elements.default_lunch_end.value <= form.elements.default_lunch_start.value ||
          form.elements.default_shift_end.value <= form.elements.default_shift_start.value ||
          form.elements.default_lunch_start.value < form.elements.default_shift_start.value ||
          form.elements.default_lunch_end.value > form.elements.default_shift_end.value) {
        throw new Error("Confira a ordem dos horários: almoço e expediente devem estar dentro da jornada.");
      }
      const { error } = await client.from("app_settings").upsert(entries.map(([setting_key, setting_value]) => ({
        setting_key, setting_value, updated_by: currentUser.id
      })), { onConflict: "setting_key" });
      if (error) throw error;
      message.textContent = "Configurações atualizadas.";
      message.classList.add("success");
      showGlobalMessage("Configurações atualizadas.", "success");
    } catch (error) {
      message.textContent = error.message || "Não foi possível salvar as configurações.";
    } finally {
      button.disabled = false;
    }
  });
  viewContainer.querySelector("#cleanup-uploads").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { data: paths, error: listError } = await client.rpc("list_expired_upload_paths");
      if (listError) throw listError;
      const objectPaths = (paths || []).map((item) => item.object_path);
      if (objectPaths.length) {
        const { error: removeError } = await client.storage.from("operational-photos").remove(objectPaths);
        if (removeError) throw removeError;
      }
      const { error: purgeError } = await client.rpc("purge_expired_submission_intents");
      if (purgeError) throw purgeError;
      showGlobalMessage(`${objectPaths.length} arquivo(s) temporário(s) removido(s).`, "success");
      await renderSettings();
    } catch (error) {
      showGlobalMessage(`Falha na limpeza de uploads temporários: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  });
}

const viewRenderers = {
  overview: () => renderDashboard(viewContainer, client),
  operators: () => renderOperators(viewContainer, client),
  works: () => renderWorksites(viewContainer, client),
  daily: () => renderDaily(viewContainer, client),
  photos: () => renderPhotos(viewContainer, client),
  locations: () => renderLocations(viewContainer, client),
  reports: () => renderReports(viewContainer, client),
  settings: renderSettings
};

async function navigate(view, updateHistory = true) {
  if (!viewRenderers[view]) return;
  currentView = view;
  title.textContent = viewLabels[view];
  document.querySelectorAll(".nav-link[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  document.querySelector("#sidebar").classList.remove("open");
  viewContainer.innerHTML = '<div class="loading-panel">Carregando dados seguros…</div>';
  if (updateHistory) history.replaceState({ view }, "", `#${view}`);
  try {
    await viewRenderers[view]();
  } catch (error) {
    viewContainer.innerHTML = `<div class="panel empty-state"><strong>Não foi possível carregar esta página</strong>${escapeHtml(error.message || "Verifique sua conexão e tente novamente.")}<div style="margin-top:14px"><button class="button button-outline" id="retry-view">Tentar novamente</button></div></div>`;
    viewContainer.querySelector("#retry-view").addEventListener("click", () => navigate(view, false));
  }
}

async function start() {
  if (!isSupabaseConfigured()) {
    viewContainer.innerHTML = '<div class="panel empty-state"><strong>Supabase não configurado</strong>Preencha a URL e a chave pública em js/config.js conforme o README.md.</div>';
    return;
  }
  client = requireSupabase();
  try {
    if (!(await ensureAdministrator())) return;
  } catch (error) {
    viewContainer.innerHTML = `<div class="panel empty-state"><strong>Falha de autenticação</strong>${escapeHtml(error.message)}</div>`;
    return;
  }
  document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Cuiaba", dateStyle: "full"
  }).format(new Date());
  document.querySelectorAll(".nav-link[data-view]").forEach((item) => {
    item.addEventListener("click", () => navigate(item.dataset.view));
  });
  document.querySelector("#menu-toggle").addEventListener("click", () => {
    document.querySelector("#sidebar").classList.toggle("open");
  });
  document.querySelector("#sign-out").addEventListener("click", async () => {
    const { error } = await client.auth.signOut();
    if (error) showGlobalMessage(`Não foi possível sair: ${error.message}`, "error");
    else window.location.replace("login.html");
  });
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") window.location.replace("login.html");
  });
  channel = client.channel("w2-operational-records")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "operational_records" }, () => {
      showGlobalMessage("Novo registro recebido; atualizando os dados.", "success");
      if (currentView === "overview" || currentView === "daily" || currentView === "photos" || currentView === "locations") {
        navigate(currentView, false);
      }
    }).subscribe();
  await navigate(location.hash.slice(1) || "overview", false);
}

window.addEventListener("unhandledrejection", (event) => {
  const message = event.reason?.message || "Ocorreu um erro inesperado.";
  showGlobalMessage(message, "error");
});

window.addEventListener("beforeunload", () => {
  if (channel && client) client.removeChannel(channel);
});

start();
