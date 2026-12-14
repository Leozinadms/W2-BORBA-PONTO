import { PAGE_SIZE, PHOTO_BUCKET } from "./config.js";
import {
  EVENT_LABELS, escapeHtml, localDateKey, localDayBounds, timeInCuiaba,
  formatDateTime, calculateHours, statusBadge, showGlobalMessage
} from "./admin-common.js";

async function getFilters(client) {
  const [operators, worksites] = await Promise.all([
    client.from("operators").select("id,full_name").order("full_name"),
    client.from("worksites").select("id,name").order("name")
  ]);
  if (operators.error) throw operators.error;
  if (worksites.error) throw worksites.error;
  return { operators: operators.data || [], worksites: worksites.data || [] };
}

function filterOptions(items, label) {
  return `<option value="">Todos ${label}</option>` + items.map((item) =>
    `<option value="${item.id}">${escapeHtml(item.full_name || item.name)}</option>`
  ).join("");
}

function statusForDay(operator, events, tolerance, nowMinutes) {
  if (!operator) return { text: "Conferir identificação", kind: "warning" };
  if (!operator.is_active) return { text: "Cadastro inativo", kind: "neutral" };
  if (events.departure) return { text: "Expediente finalizado", kind: "neutral" };
  if (events.lunch_start && !events.lunch_end) return { text: "Em horário de almoço", kind: "info" };
  const [hours, minutes] = String(operator.shift_start).split(":").map(Number);
  const due = hours * 60 + minutes + tolerance;
  if (events.arrival) {
    const arrival = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false })
      .format(new Date(events.arrival)).split(":").map(Number);
    return arrival[0] * 60 + arrival[1] > due
      ? { text: "Atrasado", kind: "warning" }
      : { text: "Presente", kind: "success" };
  }
  if (nowMinutes > due) return { text: "Atrasado", kind: "warning" };
  return { text: "Pendente", kind: "danger" };
}

export async function renderDaily(container, client) {
  const date = localDateKey();
  const bounds = localDayBounds(date);
  const [{ data: operators, error: operatorError }, { data: settings, error: settingsError },
    { data: records, error: recordError }] = await Promise.all([
    client.from("operators").select("id,full_name,shift_start,lunch_start,lunch_end,shift_end,is_active").order("full_name"),
    client.from("app_settings").select("setting_key,setting_value"),
    client.from("operational_records").select("operator_id,operator_label,worksite_label,event_type,received_at,review_status")
      .gte("received_at", bounds.start).lt("received_at", bounds.end).order("received_at")
  ]);
  if (operatorError) throw operatorError;
  if (settingsError) throw settingsError;
  if (recordError) throw recordError;
  const settingMap = Object.fromEntries((settings || []).map((item) => [item.setting_key, item.setting_value]));
  const tolerance = Number(settingMap.late_tolerance_minutes ?? 10);
  const nowText = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const nowMinutes = nowText.split(":").reduce((sum, item) => sum * 60 + Number(item), 0);
  const operatorByName = new Map((operators || []).map((operator) => [
    operator.full_name.trim().toLocaleLowerCase("pt-BR"), operator
  ]));
  const eventMap = new Map((operators || []).filter((operator) => operator.is_active).map((operator) => [
    operator.full_name.trim().toLocaleLowerCase("pt-BR"),
    { operator, operatorLabel: operator.full_name, events: {}, worksite: "" }
  ]));
  for (const record of records || []) {
    const key = record.operator_label.trim().toLocaleLowerCase("pt-BR");
    let item = eventMap.get(key);
    if (!item) {
      item = {
        operator: operatorByName.get(key) || null,
        operatorLabel: record.operator_label,
        events: {},
        worksite: ""
      };
      eventMap.set(key, item);
    }
    if (!item.events[record.event_type]) item.events[record.event_type] = record.received_at;
    item.worksite = record.worksite_label || item.worksite;
    item.worksiteNeedsReview = record.review_status === "flagged";
  }
  const dailyRows = [...eventMap.values()];
  container.innerHTML = `<div class="view-heading"><div><h2>Controle diário</h2><p>Acompanhamento de registros recebidos em ${escapeHtml(date.split("-").reverse().join("/"))}.</p></div><span class="badge warning">Tolerância de atraso: ${tolerance} min</span></div>
    <div class="note-box" style="margin-bottom:14px">O total de horas só é exibido quando chegada, saída e os dois eventos de almoço estão presentes e cronologicamente corretos. Isso evita estimativas em jornadas incompletas.</div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Operador</th><th>Obra</th><th>Chegada</th><th>Saída almoço</th><th>Retorno almoço</th><th>Saída obra</th><th>Horas trabalhadas</th><th>Situação</th></tr></thead><tbody>${dailyRows.map((state) => {
      const operator = state.operator;
      const hours = calculateHours(state.events);
      const status = statusForDay(operator, state.events, tolerance, nowMinutes);
      return `<tr><td class="table-primary">${escapeHtml(operator?.full_name || state.operatorLabel || "—")}</td><td>${escapeHtml(state.worksite || "—")} ${state.worksiteNeedsReview ? statusBadge("Conferir", "warning") : ""}</td>
        <td class="daily-cell">${state.events.arrival ? timeInCuiaba(state.events.arrival) : statusBadge("Pendente", "danger")}</td>
        <td class="daily-cell">${state.events.lunch_start ? timeInCuiaba(state.events.lunch_start) : statusBadge("Pendente", "danger")}</td>
        <td class="daily-cell">${state.events.lunch_end ? timeInCuiaba(state.events.lunch_end) : statusBadge("Pendente", "danger")}</td>
        <td class="daily-cell">${state.events.departure ? timeInCuiaba(state.events.departure) : statusBadge("Pendente", "danger")}</td>
        <td>${hours ? `${hours} h` : "—"}</td><td>${statusBadge(status.text, status.kind)}</td></tr>`;
    }).join("") || '<tr><td colspan="8" class="empty-state">Nenhum operador ou registro cadastrado.</td></tr>'}</tbody></table></div>`;
}

export async function renderPhotos(container, client) {
  const filters = await getFilters(client);
  const state = { page: 0 };
  container.innerHTML = `<div class="view-heading"><div><h2>Registros fotográficos</h2><p>Fotos privadas, acessíveis somente nesta sessão administrativa.</p></div></div>
    <div class="filter-grid">
      <div><label for="photo-operator">Operador</label><select id="photo-operator">${filterOptions(filters.operators, "operadores")}</select></div>
      <div><label for="photo-worksite">Obra</label><select id="photo-worksite">${filterOptions(filters.worksites, "obras")}</select></div>
      <div><label for="photo-type">Tipo</label><select id="photo-type"><option value="">Todos os tipos</option>${Object.entries(EVENT_LABELS).map(([key, text]) => `<option value="${key}">${text}</option>`).join("")}</select></div>
      <div><label for="photo-search">Pesquisa</label><input id="photo-search" type="search" placeholder="Nome do operador ou obra"></div>
      <div><label for="photo-from">Data inicial</label><input id="photo-from" type="date"></div>
      <div><label for="photo-to">Data final</label><input id="photo-to" type="date"></div>
      <div class="filter-actions"><button class="button button-outline" id="clear-photo-filters">Limpar filtros</button></div>
    </div>
    <div id="photo-results"></div>`;
  const results = container.querySelector("#photo-results");
  const loadPage = async () => {
    const from = container.querySelector("#photo-from").value;
    const to = container.querySelector("#photo-to").value;
    if (from && to && from > to) throw new Error("A data inicial não pode ser posterior à data final.");
    const search = container.querySelector("#photo-search").value.trim();
    let query = client.from("operational_records").select(
      "id,operator_id,operator_label,worksite_id,worksite_label,event_type,received_at,photo_path,photo_details,latitude,longitude,gps_accuracy_m,review_status",
      { count: "exact" }
    ).order("received_at", { ascending: false }).range(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE - 1);
    const operatorId = container.querySelector("#photo-operator").value;
    const worksiteId = container.querySelector("#photo-worksite").value;
    const eventType = container.querySelector("#photo-type").value;
    if (operatorId) query = query.eq("operator_id", operatorId);
    if (worksiteId) query = query.eq("worksite_id", worksiteId);
    if (eventType) query = query.eq("event_type", eventType);
    if (from) query = query.gte("received_at", localDayBounds(from).start);
    if (to) query = query.lt("received_at", localDayBounds(to).end);
    if (search) {
      const escapedSearch = search.replace(/\\/g, "\\\\").replace(/[%_(),]/g, "\\$&");
      query = query.or(`operator_label.ilike.%${escapedSearch}%,worksite_label.ilike.%${escapedSearch}%`);
    }
    const { data, error, count } = await query;
    if (error) throw error;
    const records = data || [];
    const cards = await Promise.all(records.map(async (record) => {
      const { data: signed, error: signedError } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(record.photo_path, 3600);
      if (signedError) throw signedError;
      const { data: download, error: downloadError } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(record.photo_path, 3600, { download: true });
      if (downloadError) throw downloadError;
      const mapUrl = `https://www.google.com/maps?q=${record.latitude},${record.longitude}`;
      return `<article class="photo-card"><img class="photo-thumb" loading="lazy" src="${escapeHtml(signed.signedUrl)}" alt="Foto enviada por ${escapeHtml(record.operator_label || "operador")}" data-lightbox="${escapeHtml(signed.signedUrl)}">
        <div class="photo-content"><h3>${escapeHtml(record.operator_label || "Operador")}</h3>
        <div class="photo-meta">${escapeHtml(record.worksite_label || "Obra")}<br>${escapeHtml(EVENT_LABELS[record.event_type] || record.event_type)}<br>Recebido: ${formatDateTime(record.received_at)}<br>Situação: ${escapeHtml(record.review_status === "flagged" ? "Identificação — conferir" : record.review_status === "received" ? "Recebido" : record.review_status)}<br>GPS: ${Number(record.latitude).toFixed(5)}, ${Number(record.longitude).toFixed(5)} · ±${Math.round(record.gps_accuracy_m)} m${record.photo_details ? `<br>Foto: ${escapeHtml(record.photo_details)}` : ""}</div>
        <div class="photo-actions"><a class="small-button" href="${escapeHtml(download.signedUrl)}" download>Baixar foto</a><a class="small-button" href="${mapUrl}" target="_blank" rel="noopener">Abrir mapa</a><button type="button" class="small-button" data-locate="${record.id}">Ver no mapa</button></div></div></article>`;
    }));
    results.innerHTML = `<div class="photo-grid">${cards.join("") || '<div class="panel empty-state"><strong>Nenhuma foto encontrada</strong>Altere os filtros ou aguarde novos registros.</div>'}</div>
      <div class="pagination"><button class="small-button" id="photo-prev" ${state.page === 0 ? "disabled" : ""}>Anterior</button><span>Página ${state.page + 1} · ${count || 0} registros</span><button class="small-button" id="photo-next" ${(state.page + 1) * PAGE_SIZE >= (count || 0) ? "disabled" : ""}>Próxima</button></div>`;
    results.querySelector("#photo-prev").addEventListener("click", () => { state.page--; loadPage().catch(fail); });
    results.querySelector("#photo-next").addEventListener("click", () => { state.page++; loadPage().catch(fail); });
    results.querySelectorAll("[data-lightbox]").forEach((image) => image.addEventListener("click", () => {
      const root = document.querySelector("#modal-root");
      root.innerHTML = `<div class="lightbox"><button aria-label="Fechar" type="button">×</button><img src="${escapeHtml(image.dataset.lightbox)}" alt="${escapeHtml(image.alt)}"></div>`;
      root.querySelector("button").addEventListener("click", () => { root.innerHTML = ""; });
    }));
    results.querySelectorAll("[data-locate]").forEach((button) => button.addEventListener("click", () => {
      const record = records.find((item) => item.id === button.dataset.locate);
      document.querySelector('[data-view="locations"]').click();
      window.w2PendingFocusLocation = { latitude: record.latitude, longitude: record.longitude };
    }));
  };
  const fail = (error) => { results.innerHTML = `<div class="panel empty-state"><strong>Não foi possível carregar as fotos</strong>${escapeHtml(error.message)}</div>`; };
  for (const selector of ["#photo-operator", "#photo-worksite", "#photo-type", "#photo-from", "#photo-to"]) {
    container.querySelector(selector).addEventListener("change", () => { state.page = 0; loadPage().catch(fail); });
  }
  let searchTimer;
  container.querySelector("#photo-search").addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { state.page = 0; loadPage().catch(fail); }, 350);
  });
  container.querySelector("#clear-photo-filters").addEventListener("click", () => {
    container.querySelectorAll(".filter-grid select,.filter-grid input").forEach((item) => { item.value = ""; });
    state.page = 0;
    loadPage().catch(fail);
  });
  await loadPage();
}

export async function renderLocations(container, client) {
  if (!window.L) throw new Error("Não foi possível carregar Leaflet; verifique a conexão com a CDN.");
  const { data, error } = await client.from("operational_records")
    .select("id,latitude,longitude,received_at,event_type,operator_label,worksite_label")
    .order("received_at", { ascending: false }).limit(500);
  if (error) throw error;
  container.innerHTML = `<div class="view-heading"><div><h2>Localização</h2><p>Localização informada pelo navegador no instante do registro; não representa verificação independente.</p></div><a class="button button-outline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>${data?.length ? '<div id="record-map" class="map-panel" aria-label="Mapa de registros operacionais"></div>' : '<div class="map-placeholder">Ainda não há registros com localização.</div>'}`;
  if (!data?.length) return;
  const map = window.L.map(container.querySelector("#record-map")).setView([-15.6014, -56.0979], 5);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const points = data || [];
  for (const item of points) {
    const marker = window.L.marker([item.latitude, item.longitude]).addTo(map);
    marker.bindPopup(`<strong>${escapeHtml(item.operator_label || "Operador")}</strong><br>${escapeHtml(item.worksite_label || "Obra")}<br>${escapeHtml(EVENT_LABELS[item.event_type] || item.event_type)}<br>${formatDateTime(item.received_at)}<br><a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${item.latitude},${item.longitude}">Abrir no Google Maps</a>`);
  }
  if (points.length) map.fitBounds(window.L.latLngBounds(points.map((item) => [item.latitude, item.longitude])).pad(0.12));
  if (window.w2PendingFocusLocation) {
    const { latitude, longitude } = window.w2PendingFocusLocation;
    window.w2PendingFocusLocation = null;
    map.setView([latitude, longitude], 17);
    window.L.marker([latitude, longitude]).addTo(map).bindPopup("Localização do registro selecionado").openPopup();
  }
  window.setTimeout(() => map.invalidateSize(), 100);
}
