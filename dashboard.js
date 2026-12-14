import { escapeHtml, localDateKey, localDayBounds, timeInCuiaba, statusBadge } from "./admin-common.js";

function toMinutes(value) {
  if (!value) return 0;
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
}

function currentMinutes() {
  const value = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false
  }).format(new Date());
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesAt(value) {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false
  }).format(new Date(value));
  const [hours, minutes] = formatted.split(":").map(Number);
  return hours * 60 + minutes;
}

function statusFor(operator, events, tolerance, nowMinutes) {
  if (!operator) return { text: "Conferir identificação", kind: "warning" };
  if (!operator.is_active) return { text: "Cadastro inativo", kind: "neutral" };
  if (events.departure) return { text: "Expediente finalizado", kind: "neutral" };
  if (events.lunch_start && !events.lunch_end) return { text: "Em horário de almoço", kind: "info" };
  const due = toMinutes(operator.shift_start) + tolerance;
  if (events.arrival) {
    return minutesAt(events.arrival) > due
      ? { text: "Atrasado", kind: "warning" }
      : { text: "Presente", kind: "success" };
  }
  if (nowMinutes > due) return { text: "Atrasado", kind: "warning" };
  return { text: "Pendente", kind: "danger" };
}

function chartOptions() {
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } } },
    scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: "#edf0ed" } } }
  };
}

export async function renderDashboard(container, client) {
  for (const chart of renderDashboard.charts || []) chart.destroy();
  renderDashboard.charts = [];
  const today = localDateKey();
  const bounds = localDayBounds(today);
  const [{ data: operators, error: operatorError }, { data: worksites, error: worksiteError },
    { data: settings, error: settingsError }] = await Promise.all([
      client.from("operators").select("id,full_name,shift_start,lunch_start,lunch_end,shift_end,is_active").order("full_name"),
      client.from("worksites").select("id,name").eq("is_active", true).order("name"),
      client.from("app_settings").select("setting_key,setting_value")
    ]);
  if (operatorError) throw operatorError;
  if (worksiteError) throw worksiteError;
  if (settingsError) throw settingsError;
  const { data: records, error: recordError } = await client.from("operational_records")
    .select("operator_id,operator_label,worksite_id,worksite_label,event_type,received_at,review_status")
    .gte("received_at", bounds.start).lt("received_at", bounds.end).order("received_at");
  if (recordError) throw recordError;
  const settingMap = Object.fromEntries((settings || []).map((item) => [item.setting_key, item.setting_value]));
  const tolerance = Number(settingMap.late_tolerance_minutes ?? 10);
  const active = (operators || []).filter((operator) => operator.is_active);
  const operatorByName = new Map((operators || []).map((operator) => [
    operator.full_name.trim().toLocaleLowerCase("pt-BR"), operator
  ]));
  const byOperator = new Map(active.map((operator) => [
    operator.full_name.trim().toLocaleLowerCase("pt-BR"),
    { operator, operatorLabel: operator.full_name }
  ]));
  for (const record of records || []) {
    const key = record.operator_label.trim().toLocaleLowerCase("pt-BR");
    let events = byOperator.get(key);
    if (!events) {
      events = {
        operator: operatorByName.get(key) || null,
        operatorLabel: record.operator_label,
        hasRecords: true
      };
      byOperator.set(key, events);
    }
    events[record.event_type] = record.received_at;
    events.worksite = record.worksite_label;
    events.worksiteNeedsReview = record.review_status === "flagged";
  }
  const now = currentMinutes();
  const statuses = [...byOperator.values()].map((item) => statusFor(item.operator, item, tolerance, now));
  const count = (text) => statuses.filter((item) => item.text === text).length;
  const late = count("Atrasado");
  const present = [...byOperator.values()].filter((events) => {
    return Boolean(events.arrival && !events.departure);
  }).length;
  const registered = (records || []).length;
  const expectedEvents = active.length * 4;
  const percent = expectedEvents ? Math.min(100, Math.round((registered / expectedEvents) * 100)) : 0;
  const photosQuery = await client.from("operational_records").select("id", { count: "exact", head: true });
  if (photosQuery.error) throw photosQuery.error;

  const weekdayLabels = [];
  const weekdayRanges = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(`${today}T12:00:00-04:00`);
    date.setUTCDate(date.getUTCDate() - offset);
    const key = localDateKey(date);
    weekdayRanges.push(localDayBounds(key));
    weekdayLabels.push(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", weekday: "short" }).format(date));
  }
  const weekdayResults = await Promise.all(weekdayRanges.map((range) => client.from("operational_records")
    .select("id", { count: "exact", head: true }).gte("received_at", range.start).lt("received_at", range.end)));
  const failedWeekday = weekdayResults.find((result) => result.error);
  if (failedWeekday) throw failedWeekday.error;
  const weekdayValues = weekdayResults.map((result) => result.count || 0);

  container.innerHTML = `
    <div class="view-heading"><div><h2>Resumo operacional</h2><p>Indicadores do dia ${escapeHtml(today.split("-").reverse().join("/"))}; recebimento oficial no horário de Cuiabá.</p></div><button class="button button-outline" id="refresh-dashboard">Atualizar</button></div>
    <section class="metric-grid" aria-label="Indicadores">
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Operadores cadastrados</div><div class="metric-value">${(operators || []).length}</div><div class="metric-note">${active.length} ativos</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Presentes</div><div class="metric-value">${present}</div><div class="metric-note">Chegada registrada, sem saída final</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Pendentes</div><div class="metric-value">${count("Pendente")}</div><div class="metric-note">Ainda dentro da tolerância</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Atrasados</div><div class="metric-value">${late}</div><div class="metric-note">Sem chegada após tolerância</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Em horário de almoço</div><div class="metric-value">${count("Em horário de almoço")}</div><div class="metric-note">Saída para almoço registrada</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Expediente finalizado</div><div class="metric-value">${count("Expediente finalizado")}</div><div class="metric-note">Saída da obra registrada</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Fotos recebidas</div><div class="metric-value">${photosQuery.count || 0}</div><div class="metric-note">${registered} registros hoje</div></article>
      <article class="metric-card"><div class="metric-accent"></div><div class="metric-label">Registros realizados</div><div class="metric-value">${percent}%</div><div class="metric-note">${registered} de ${expectedEvents} eventos previstos</div></article>
    </section>
    <section class="chart-grid">
      <article class="panel"><div class="panel-header"><div><h3>Presença de hoje</h3><p class="panel-subtitle">Situação calculada com os registros recebidos</p></div></div><div class="chart-wrap"><canvas id="presence-chart" aria-label="Gráfico de presença"></canvas></div></article>
      <article class="panel"><div class="panel-header"><div><h3>Registros por obra</h3><p class="panel-subtitle">Quantidade de eventos recebidos hoje</p></div></div><div class="chart-wrap"><canvas id="worksite-chart" aria-label="Gráfico de registros por obra"></canvas></div></article>
    </section>
    <section class="panel"><div class="panel-header"><div><h3>Acompanhamento semanal</h3><p class="panel-subtitle">Registros recebidos nos últimos sete dias</p></div></div><div class="chart-wrap"><canvas id="weekly-chart" aria-label="Gráfico semanal"></canvas></div></section>
    <section class="panel" style="margin-top:16px"><div class="panel-header"><div><h3>Situação dos operadores</h3><p class="panel-subtitle">Horários e situação calculados para hoje</p></div><span class="badge">${active.length} ativos</span></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Operador</th><th>Obra recente</th><th>Chegada</th><th>Situação</th></tr></thead><tbody>
      ${[...byOperator.entries()].map(([key, events]) => {
        const operator = events.operator;
        const status = statusFor(operator, events, tolerance, now);
        const arrival = events.arrival ? timeInCuiaba(events.arrival) : "—";
        return `<tr><td class="table-primary">${escapeHtml(operator?.full_name || events.operatorLabel || key)}</td><td>${escapeHtml(events.worksite || "—")} ${events.worksiteNeedsReview ? statusBadge("Conferir", "warning") : ""}</td><td>${arrival}</td><td>${statusBadge(status.text, status.kind)}</td></tr>`;
      }).join("") || '<tr><td colspan="4" class="empty-state">Nenhum operador cadastrado.</td></tr>'}
      </tbody></table></div></section>`;

  container.querySelector("#refresh-dashboard").addEventListener("click", () => renderDashboard(container, client).catch((error) => {
    container.innerHTML = `<div class="panel empty-state"><strong>Não foi possível atualizar o painel</strong>${escapeHtml(error.message)}</div>`;
  }));
  if (!window.Chart) throw new Error("Não foi possível carregar Chart.js; verifique a conexão com a CDN.");
  const palette = ["#174B36", "#eab308", "#b42318", "#2563eb", "#94a3b8", "#8b5cf6"];
  renderDashboard.charts.push(new Chart(container.querySelector("#presence-chart"), {
    type: "doughnut",
    data: { labels: ["Presentes", "Pendentes", "Atrasados", "Almoço", "Finalizados", "Conferir identificação"], datasets: [{ data: [present, count("Pendente"), late, count("Em horário de almoço"), count("Expediente finalizado"), count("Conferir identificação")], backgroundColor: palette, borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 7 } } } }
  }));
  const perWorksite = new Map((worksites || []).map((worksite) => [worksite.name, 0]));
  for (const record of records || []) {
    const name = record.worksite_label || "Obra sem identificação";
    perWorksite.set(name, (perWorksite.get(name) || 0) + 1);
  }
  renderDashboard.charts.push(new Chart(container.querySelector("#worksite-chart"), {
    type: "bar",
    data: { labels: [...perWorksite.keys()], datasets: [{ label: "Registros", data: [...perWorksite.values()], backgroundColor: "#174B36", borderRadius: 5 }] },
    options: { ...chartOptions(), plugins: { legend: { display: false } } }
  }));
  renderDashboard.charts.push(new Chart(container.querySelector("#weekly-chart"), {
    type: "line",
    data: { labels: weekdayLabels, datasets: [{ label: "Registros", data: weekdayValues, borderColor: "#174B36", backgroundColor: "rgba(23,75,54,.12)", tension: .3, fill: true }] },
    options: chartOptions()
  }));
}
