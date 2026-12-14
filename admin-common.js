export const EVENT_LABELS = {
  arrival: "Chegada na obra",
  lunch_start: "Saída para almoço",
  lunch_end: "Retorno do almoço",
  departure: "Saída da obra"
};

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

export function showGlobalMessage(text, kind = "info") {
  const element = document.querySelector("#global-message");
  element.textContent = text;
  element.className = `global-message visible ${kind}`;
  window.clearTimeout(showGlobalMessage.timer);
  showGlobalMessage.timer = window.setTimeout(() => {
    element.className = "global-message";
  }, 6000);
}

export function closeModal() {
  document.querySelector("#modal-root").innerHTML = "";
}

export function openModal(title, bodyHtml, onSubmit, submitLabel = "Salvar") {
  const root = document.querySelector("#modal-root");
  root.innerHTML = `<div class="modal-backdrop" role="presentation"><section class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><div class="modal-heading"><h2>${escapeHtml(title)}</h2><button class="modal-close" type="button" aria-label="Fechar">×</button></div><form id="modal-form">${bodyHtml}<div class="modal-actions"><button type="button" class="button button-outline" data-close-modal>Cancelar</button><button type="submit" class="button button-primary">${escapeHtml(submitLabel)}</button></div><p class="form-message" id="modal-error" role="status"></p></form></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", closeModal);
  root.querySelector("[data-close-modal]").addEventListener("click", closeModal);
  root.querySelector(".modal-backdrop").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  root.querySelector("#modal-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = root.querySelector('[type="submit"]');
    const errorNode = root.querySelector("#modal-error");
    button.disabled = true;
    errorNode.textContent = "";
    try {
      await onSubmit(new FormData(event.currentTarget));
      closeModal();
      showGlobalMessage("Alterações salvas com sucesso.", "success");
    } catch (error) {
      errorNode.textContent = error.message || "Não foi possível salvar. Tente novamente.";
      button.disabled = false;
    }
  });
}

export function localDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Cuiaba", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function dateKeyInCuiaba(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Cuiaba", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function localDayBounds(dateKey) {
  return {
    start: new Date(`${dateKey}T00:00:00-04:00`).toISOString(),
    end: new Date(new Date(`${dateKey}T00:00:00-04:00`).getTime() + 86400000).toISOString()
  };
}

export function timeInCuiaba(value) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit", hour12: false
  }).format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Cuiaba", dateStyle: "short", timeStyle: "short"
  }).format(new Date(value));
}

export function calculateHours(events) {
  const names = ["arrival", "lunch_start", "lunch_end", "departure"];
  const values = names.map((name) => events[name] ? new Date(events[name]).getTime() : null);
  if (values.some((value) => value === null)) return null;
  const [arrival, lunchStart, lunchEnd, departure] = values;
  if (!(arrival < lunchStart && lunchStart < lunchEnd && lunchEnd < departure)) return null;
  const worked = departure - arrival - (lunchEnd - lunchStart);
  return worked > 0 ? (worked / 3600000).toFixed(2) : null;
}

export function asInputTime(value) {
  return String(value || "").slice(0, 5);
}

export function toCsv(rows, filename) {
  const content = "\uFEFF" + rows.map((row) =>
    row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(";")
  ).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function listRecords(client, { start, end, operatorId, worksiteId, limit = 1000 } = {}) {
  let query = client.from("operational_records")
    .select("id,operator_id,operator_label,worksite_id,worksite_label,event_type,received_at,photo_path,photo_content_type,photo_size_bytes,photo_details,latitude,longitude,gps_accuracy_m,review_status,operators(full_name,shift_start,lunch_start,lunch_end,shift_end)")
    .order("received_at", { ascending: false }).limit(limit);
  if (start) query = query.gte("received_at", start);
  if (end) query = query.lt("received_at", end);
  if (operatorId) query = query.eq("operator_id", operatorId);
  if (worksiteId) query = query.eq("worksite_id", worksiteId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export function statusBadge(text, kind = "neutral") {
  return `<span class="badge ${kind}">${escapeHtml(text)}</span>`;
}
