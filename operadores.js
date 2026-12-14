import { escapeHtml, openModal, formatDateTime, EVENT_LABELS, calculateHours, statusBadge } from "./admin-common.js";

const field = (name, label, value = "", type = "text", required = false) =>
  `<div class="form-field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" value="${escapeHtml(value)}" ${required ? "required" : ""}></div>`;

function showHistoryModal(operator, rows) {
  const root = document.querySelector("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" role="presentation"><section class="modal-card" role="dialog" aria-modal="true" aria-label="Histórico do operador"><div class="modal-heading"><div><h2>Histórico — ${escapeHtml(operator.full_name)}</h2><p class="panel-subtitle">Registros recebidos, em ordem cronológica decrescente.</p></div><button class="modal-close" type="button" aria-label="Fechar">×</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Recebido em</th><th>Obra</th><th>Registro</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${formatDateTime(row.received_at)}</td><td>${escapeHtml(row.worksite_label || "—")} ${row.review_status === "flagged" ? statusBadge("Conferir", "warning") : ""}</td><td>${escapeHtml(EVENT_LABELS[row.event_type] || row.event_type)}</td></tr>`).join("") || '<tr><td colspan="3" class="empty-state">Nenhum registro localizado.</td></tr>'}</tbody></table></div></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", () => { root.innerHTML = ""; });
}

function operatorForm(operator = {}, defaults = {}) {
  const value = (key, fallback) => operator[key] ?? defaults[key] ?? fallback;
  return `<div class="form-grid">
    ${field("full_name", "Nome completo", operator.full_name || "", "text", true)}
    ${field("phone", "Telefone", operator.phone || "", "tel")}
    ${field("job_title", "Função", operator.job_title || "", "text", true)}
    ${field("equipment", "Máquina ou equipamento", operator.equipment || "")}
    ${field("shift_start", "Início do expediente", String(value("shift_start", "07:00")).slice(0, 5), "time", true)}
    ${field("lunch_start", "Saída para almoço", String(value("lunch_start", "11:00")).slice(0, 5), "time", true)}
    ${field("lunch_end", "Retorno do almoço", String(value("lunch_end", "12:00")).slice(0, 5), "time", true)}
    ${field("shift_end", "Fim do expediente", String(value("shift_end", "17:00")).slice(0, 5), "time", true)}
    <div class="form-field full"><label><input type="checkbox" name="is_active" ${operator.is_active === false ? "" : "checked"}> Operador ativo</label></div>
  </div>`;
}

export async function renderOperators(container, client) {
  const [{ data, error }, { data: settingRows, error: settingsError }] = await Promise.all([
    client.from("operators")
      .select("id,full_name,phone,job_title,equipment,shift_start,lunch_start,lunch_end,shift_end,is_active,created_at")
      .order("full_name"),
    client.from("app_settings").select("setting_key,setting_value")
      .in("setting_key", ["default_shift_start", "default_lunch_start", "default_lunch_end", "default_shift_end"])
  ]);
  if (error) throw error;
  if (settingsError) throw settingsError;
  const defaults = Object.fromEntries((settingRows || []).map((item) => [item.setting_key.replace("default_", ""), item.setting_value]));
  const rows = data || [];
  container.innerHTML = `<div class="view-heading"><div><h2>Operadores</h2><p>Cadastre e mantenha os dados e horários das equipes.</p></div><button class="button button-primary" id="add-operator">Novo operador</button></div>
    <div class="toolbar"><input id="operator-search" type="search" placeholder="Pesquisar nome, função, equipamento"><select id="operator-status"><option value="">Todos os status</option><option value="active">Ativos</option><option value="inactive">Inativos</option></select></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Operador</th><th>Função / equipamento</th><th>Telefone</th><th>Horário</th><th>Situação</th><th>Ações</th></tr></thead><tbody id="operator-rows"></tbody></table></div>`;
  const tbody = container.querySelector("#operator-rows");
  const draw = () => {
    const text = container.querySelector("#operator-search").value.toLocaleLowerCase("pt-BR");
    const active = container.querySelector("#operator-status").value;
    const filtered = rows.filter((item) =>
      (!text || [item.full_name, item.job_title, item.equipment].join(" ").toLocaleLowerCase("pt-BR").includes(text)) &&
      (!active || (active === "active") === item.is_active)
    );
    tbody.innerHTML = filtered.map((item) => `<tr>
      <td><div class="table-primary">${escapeHtml(item.full_name)}</div><div class="table-secondary">Cadastrado ${formatDateTime(item.created_at)}</div></td>
      <td>${escapeHtml(item.job_title || "—")}<div class="table-secondary">${escapeHtml(item.equipment || "—")}</div></td>
      <td>${escapeHtml(item.phone || "—")}</td>
      <td>${String(item.shift_start).slice(0, 5)}–${String(item.shift_end).slice(0, 5)}<div class="table-secondary">Almoço ${String(item.lunch_start).slice(0, 5)}–${String(item.lunch_end).slice(0, 5)}</div></td>
      <td>${statusBadge(item.is_active ? "Ativo" : "Inativo", item.is_active ? "success" : "neutral")}</td>
      <td><div class="table-actions"><button class="small-button" data-edit="${item.id}">Editar</button><button class="small-button" data-history="${item.id}">Histórico</button><button class="small-button" data-toggle="${item.id}">${item.is_active ? "Desativar" : "Ativar"}</button></div></td>
    </tr>`).join("") || '<tr><td colspan="6" class="empty-state"><strong>Nenhum operador encontrado</strong>Altere a pesquisa ou cadastre um operador.</td></tr>';
  };
  draw();
  container.querySelector("#operator-search").addEventListener("input", draw);
  container.querySelector("#operator-status").addEventListener("change", draw);
  container.querySelector("#add-operator").addEventListener("click", () => {
    openModal("Cadastrar operador", operatorForm({}, defaults), async (form) => {
      const { error: saveError } = await client.from("operators").insert({
        full_name: form.get("full_name").trim(), phone: form.get("phone").trim() || null,
        job_title: form.get("job_title").trim(), equipment: form.get("equipment").trim(),
        shift_start: form.get("shift_start"), lunch_start: form.get("lunch_start"),
        lunch_end: form.get("lunch_end"), shift_end: form.get("shift_end"),
        is_active: form.has("is_active")
      });
      if (saveError) throw saveError;
      await renderOperators(container, client);
    });
  });
  tbody.addEventListener("click", async (event) => {
    const editId = event.target.closest("[data-edit]")?.dataset.edit;
    const historyId = event.target.closest("[data-history]")?.dataset.history;
    const toggleId = event.target.closest("[data-toggle]")?.dataset.toggle;
    if (editId) {
      const operator = rows.find((item) => item.id === editId);
      openModal("Editar operador", operatorForm(operator), async (form) => {
        const { error: saveError } = await client.from("operators").update({
          full_name: form.get("full_name").trim(), phone: form.get("phone").trim() || null,
          job_title: form.get("job_title").trim(), equipment: form.get("equipment").trim(),
          shift_start: form.get("shift_start"), lunch_start: form.get("lunch_start"),
          lunch_end: form.get("lunch_end"), shift_end: form.get("shift_end"),
          is_active: form.has("is_active")
        }).eq("id", editId);
        if (saveError) throw saveError;
        await renderOperators(container, client);
      });
    } else if (historyId) {
      const operator = rows.find((item) => item.id === historyId);
      const { data: history, error: historyError } = await client.from("operational_records")
        .select("received_at,event_type,worksite_label,review_status").eq("operator_id", historyId)
        .order("received_at", { ascending: false }).limit(100);
      if (historyError) throw historyError;
      showHistoryModal(operator, history || []);
    } else if (toggleId) {
      const operator = rows.find((item) => item.id === toggleId);
      const { error: toggleError } = await client.from("operators")
        .update({ is_active: !operator.is_active }).eq("id", toggleId);
      if (toggleError) throw toggleError;
      await renderOperators(container, client);
    }
  });
}
