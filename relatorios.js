import { escapeHtml, localDateKey, localDayBounds, dateKeyInCuiaba, formatDateTime, calculateHours, toCsv, statusBadge, showGlobalMessage } from "./admin-common.js";

function shiftDate(value, days) {
  const date = new Date(`${value}T12:00:00-04:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return localDateKey(date);
}

function periodFor(type) {
  const today = localDateKey();
  if (type === "weekly") {
    const weekday = new Date(`${today}T12:00:00-04:00`).getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const start = shiftDate(today, mondayOffset);
    return { start, end: shiftDate(start, 6) };
  }
  if (type === "monthly") {
    const start = `${today.slice(0, 7)}-01`;
    const [year, month] = today.split("-").map(Number);
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { start, end: `${today.slice(0, 7)}-${String(last).padStart(2, "0")}` };
  }
  return { start: today, end: today };
}

async function getAllRecords(client, start, end, operatorId, worksiteId, operatorName, worksiteName) {
  const lower = localDayBounds(start).start;
  const upper = localDayBounds(end).end;
  const rows = [];
  let offset = 0;
  while (true) {
    let query = client.from("operational_records")
      .select("id,operator_id,operator_label,worksite_id,worksite_label,event_type,received_at,review_status,operators(shift_start)")
      .gte("received_at", lower).lt("received_at", upper)
      .order("received_at", { ascending: true }).range(offset, offset + 999);
    if (operatorId) query = query.eq("operator_id", operatorId);
    if (worksiteId) query = query.eq("worksite_id", worksiteId);
    if (operatorName) query = query.ilike("operator_label", `%${operatorName.replace(/[%_]/g, "\\$&")}%`);
    if (worksiteName) query = query.ilike("worksite_label", `%${worksiteName.replace(/[%_]/g, "\\$&")}%`);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
    offset += 1000;
    if (offset >= 10000) throw new Error("O período excede o limite seguro de exportação. Reduza o intervalo.");
  }
  return rows;
}

function summaryRows(records, tolerance) {
  const grouped = new Map();
  for (const record of records) {
    const day = dateKeyInCuiaba(record.received_at);
    const name = record.operator_label || "Operador não informado";
    const key = `${name.trim().toLocaleLowerCase("pt-BR")}:${day}`;
    if (!grouped.has(key)) grouped.set(key, {
      name, shiftStart: record.operators?.shift_start || null,
      worksite: record.worksite_label || "—", needsReview: false, events: {}, date: day
    });
    const item = grouped.get(key);
    if (!item.events[record.event_type]) item.events[record.event_type] = record.received_at;
    item.worksite = record.worksite_label || item.worksite;
    item.needsReview = item.needsReview || record.review_status === "flagged";
  }
  return [...grouped.values()].map((item) => {
    const hours = calculateHours(item.events);
    const arrival = item.events.arrival ? new Date(item.events.arrival) : null;
    const shift = item.shiftStart ? String(item.shiftStart).split(":").map(Number) : null;
    const arrivalTime = arrival && shift ? new Intl.DateTimeFormat("en-GB", { timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false }).format(arrival) : "";
    const [arrivalHour, arrivalMinute] = arrivalTime.split(":").map(Number);
    const late = arrival && shift && arrivalHour * 60 + arrivalMinute > shift[0] * 60 + shift[1] + tolerance;
    return { ...item, hours, late: Boolean(late), status: item.events.departure ? "Finalizado" : item.events.arrival ? "Presente" : "Registro pendente" };
  });
}

export async function renderReports(container, client) {
  const [{ data: operators, error: operatorError }, { data: worksites, error: worksiteError },
    { data: settings, error: settingsError }] = await Promise.all([
    client.from("operators").select("id,full_name").order("full_name"),
    client.from("worksites").select("id,name").order("name"),
    client.from("app_settings").select("setting_key,setting_value").eq("setting_key", "late_tolerance_minutes").maybeSingle()
  ]);
  if (operatorError) throw operatorError;
  if (worksiteError) throw worksiteError;
  if (settingsError) throw settingsError;
  const operatorOptions = (operators || []).map((item) => `<option value="${item.id}">${escapeHtml(item.full_name)}</option>`).join("");
  const worksiteOptions = (worksites || []).map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("");
  container.innerHTML = `<div class="view-heading"><div><h2>Relatórios</h2><p>Exporte registros operacionais em planilha, CSV ou para impressão.</p></div></div>
    <section class="panel"><div class="filter-grid">
      <div><label for="report-period">Período</label><select id="report-period"><option value="daily">Diário</option><option value="weekly">Semanal</option><option value="monthly">Mensal</option><option value="custom">Personalizado</option></select></div>
      <div><label for="report-start">Data inicial</label><input id="report-start" type="date"></div><div><label for="report-end">Data final</label><input id="report-end" type="date"></div>
      <div><label for="report-operator">Operador</label><select id="report-operator"><option value="">Todos</option>${operatorOptions}</select></div>
      <div><label for="report-operator-name">Ou pesquisar nome digitado</label><input id="report-operator-name" type="search" maxlength="120" placeholder="Nome do operador"></div>
      <div><label for="report-worksite">Obra cadastrada</label><select id="report-worksite"><option value="">Todas</option>${worksiteOptions}</select></div>
      <div><label for="report-worksite-name">Ou pesquisar nome digitado</label><input id="report-worksite-name" type="search" maxlength="160" placeholder="Nome da obra"></div>
      <div class="filter-actions"><button class="button button-primary" id="run-report">Gerar relatório</button></div>
    </div></section>
    <div id="report-content"></div>`;
  const start = container.querySelector("#report-start");
  const end = container.querySelector("#report-end");
  const period = container.querySelector("#report-period");
  const setPeriod = () => {
    if (period.value === "custom") return;
    const dates = periodFor(period.value);
    start.value = dates.start;
    end.value = dates.end;
  };
  setPeriod();
  period.addEventListener("change", setPeriod);
  const content = container.querySelector("#report-content");
  let lastRows = [];
  const render = async () => {
    if (!start.value || !end.value) throw new Error("Informe as datas do relatório.");
    if (start.value > end.value) throw new Error("A data inicial não pode ser posterior à data final.");
    const records = await getAllRecords(client, start.value, end.value,
      container.querySelector("#report-operator").value, container.querySelector("#report-worksite").value,
      container.querySelector("#report-operator-name").value.trim(),
      container.querySelector("#report-worksite-name").value.trim());
    const grouped = summaryRows(records, Number(settings?.setting_value ?? 10));
    lastRows = grouped;
    const present = grouped.filter((row) => row.events.arrival).length;
    const late = grouped.filter((row) => row.late).length;
    const pending = grouped.filter((row) => !row.events.departure).length;
    const hours = grouped.reduce((sum, row) => sum + (row.hours ? Number(row.hours) : 0), 0);
    const values = grouped.map((row) => `<tr><td>${escapeHtml(row.date.split("-").reverse().join("/"))}</td><td class="table-primary">${escapeHtml(row.name)}</td><td>${escapeHtml(row.worksite)}</td>
      <td>${row.events.arrival ? escapeHtml(formatDateTime(row.events.arrival)) : "—"}</td><td>${row.events.lunch_start ? escapeHtml(formatDateTime(row.events.lunch_start)) : "—"}</td>
      <td>${row.events.lunch_end ? escapeHtml(formatDateTime(row.events.lunch_end)) : "—"}</td><td>${row.events.departure ? escapeHtml(formatDateTime(row.events.departure)) : "—"}</td>
      <td>${row.hours ? `${row.hours} h` : "—"}</td><td>${row.needsReview ? statusBadge("Conferir dados", "warning") : ""}${row.late ? statusBadge("Atrasado", "warning") : statusBadge(row.status, row.events.arrival ? "success" : "danger")}</td></tr>`).join("");
    content.innerHTML = `<div class="report-summary">${statusBadge(`${present} presenças`, "success")}${statusBadge(`${late} atrasos`, "warning")}${statusBadge(`${pending} sem saída registrada`, "danger")}${statusBadge(`${hours.toFixed(2)} h completas`, "info")}</div>
      <div class="toolbar"><button class="button button-outline" id="export-xlsx">Exportar Excel</button><button class="button button-outline" id="export-csv">Exportar CSV</button><button class="button button-outline" id="print-report">Imprimir / PDF</button></div>
      <div class="table-wrap"><table class="data-table" id="report-table"><thead><tr><th>Data</th><th>Operador</th><th>Obra</th><th>Chegada</th><th>Saída almoço</th><th>Retorno almoço</th><th>Saída obra</th><th>Horas completas</th><th>Situação</th></tr></thead><tbody>${values || '<tr><td colspan="9" class="empty-state">Nenhum registro no período selecionado.</td></tr>'}</tbody></table></div>`;
    content.querySelector("#export-csv").addEventListener("click", () => {
      const csvRows = [["Data", "Operador", "Obra", "Chegada", "Saída almoço", "Retorno almoço", "Saída obra", "Horas completas", "Situação"]];
      for (const row of lastRows) csvRows.push([
        row.date, row.name, row.worksite, row.events.arrival ? formatDateTime(row.events.arrival) : "",
        row.events.lunch_start ? formatDateTime(row.events.lunch_start) : "",
        row.events.lunch_end ? formatDateTime(row.events.lunch_end) : "",
        row.events.departure ? formatDateTime(row.events.departure) : "", row.hours || "",
        [row.needsReview ? "Conferir dados" : "", row.late ? "Atrasado" : row.status].filter(Boolean).join("; ")
      ]);
      toCsv(csvRows, `w2-relatorio-${start.value}-${end.value}.csv`);
    });
    content.querySelector("#export-xlsx").addEventListener("click", () => {
      if (!window.XLSX) {
        showGlobalMessage("Não foi possível carregar SheetJS. Verifique a conexão e tente novamente.", "error");
        return;
      }
      const workbook = window.XLSX.utils.table_to_book(content.querySelector("#report-table"), { sheet: "Relatório" });
      window.XLSX.writeFile(workbook, `w2-relatorio-${start.value}-${end.value}.xlsx`);
    });
    content.querySelector("#print-report").addEventListener("click", () => window.print());
  };
  container.querySelector("#run-report").addEventListener("click", () => render().catch((error) => {
    content.innerHTML = `<div class="panel empty-state"><strong>Não foi possível gerar o relatório</strong>${escapeHtml(error.message)}</div>`;
  }));
  await render();
}
