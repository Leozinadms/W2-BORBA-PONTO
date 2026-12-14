import { escapeHtml, openModal, formatDateTime, statusBadge } from "./admin-common.js";

function worksiteForm(worksite = {}) {
  return `<div class="form-grid">
    <div class="form-field"><label for="w-name">Nome da obra</label><input id="w-name" name="name" required maxlength="160" value="${escapeHtml(worksite.name || "")}"></div>
    <div class="form-field"><label for="w-company">Empresa contratante</label><input id="w-company" name="contracting_company" maxlength="160" value="${escapeHtml(worksite.contracting_company || "")}"></div>
    <div class="form-field full"><label for="w-address">Endereço completo</label><input id="w-address" name="address" maxlength="300" value="${escapeHtml(worksite.address || "")}"></div>
    <div class="form-field"><label for="w-city">Cidade</label><input id="w-city" name="city" maxlength="100" value="${escapeHtml(worksite.city || "")}"></div>
    <div class="form-field"><label for="w-state">Estado (UF)</label><input id="w-state" name="state" maxlength="2" value="${escapeHtml(worksite.state || "")}"></div>
    <div class="form-field"><label for="w-manager">Responsável</label><input id="w-manager" name="manager" maxlength="120" value="${escapeHtml(worksite.manager || "")}"></div>
    <div class="form-field"><label for="w-status">Situação da obra</label><select id="w-status" name="status"><option value="active" ${worksite.status === "active" || !worksite.status ? "selected" : ""}>Ativa</option><option value="paused" ${worksite.status === "paused" ? "selected" : ""}>Pausada</option><option value="completed" ${worksite.status === "completed" ? "selected" : ""}>Concluída</option></select></div>
    <div class="form-field"><label for="w-latitude">Latitude</label><input id="w-latitude" name="latitude" type="number" step="any" min="-90" max="90" value="${escapeHtml(worksite.latitude ?? "")}"></div>
    <div class="form-field"><label for="w-longitude">Longitude</label><input id="w-longitude" name="longitude" type="number" step="any" min="-180" max="180" value="${escapeHtml(worksite.longitude ?? "")}"></div>
    <div class="form-field full"><label for="w-notes">Observações</label><textarea id="w-notes" name="notes" maxlength="2000">${escapeHtml(worksite.notes || "")}</textarea></div>
    <div class="form-field full"><label><input type="checkbox" name="is_active" ${worksite.is_active === false ? "" : "checked"}> Obra disponível para registros</label></div>
  </div>`;
}

function formValues(form) {
  const latitude = form.get("latitude");
  const longitude = form.get("longitude");
  return {
    name: form.get("name").trim(), contracting_company: form.get("contracting_company").trim(),
    address: form.get("address").trim(), city: form.get("city").trim(),
    state: form.get("state").trim().toUpperCase(), manager: form.get("manager").trim(),
    status: form.get("status"), latitude: latitude ? Number(latitude) : null,
    longitude: longitude ? Number(longitude) : null, notes: form.get("notes").trim(),
    is_active: form.has("is_active")
  };
}

export async function renderWorksites(container, client) {
  const { data, error } = await client.from("worksites")
    .select("id,name,contracting_company,address,city,state,manager,latitude,longitude,status,is_active,notes,created_at")
    .order("name");
  if (error) throw error;
  const rows = data || [];
  container.innerHTML = `<div class="view-heading"><div><h2>Obras</h2><p>Gerencie locais de trabalho, responsáveis e disponibilidade.</p></div><button class="button button-primary" id="add-worksite">Nova obra</button></div>
    <div class="toolbar"><input id="worksite-search" type="search" placeholder="Pesquisar obra, cidade ou contratante"><select id="worksite-status"><option value="">Todas as situações</option><option value="active">Ativas</option><option value="inactive">Inativas</option></select></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Obra</th><th>Contratante</th><th>Localização</th><th>Responsável</th><th>Situação</th><th>Ações</th></tr></thead><tbody id="worksite-rows"></tbody></table></div>`;
  const tbody = container.querySelector("#worksite-rows");
  const draw = () => {
    const text = container.querySelector("#worksite-search").value.toLocaleLowerCase("pt-BR");
    const active = container.querySelector("#worksite-status").value;
    const filtered = rows.filter((item) =>
      (!text || [item.name, item.city, item.contracting_company, item.address].join(" ").toLocaleLowerCase("pt-BR").includes(text)) &&
      (!active || (active === "active") === item.is_active)
    );
    tbody.innerHTML = filtered.map((item) => `<tr><td><div class="table-primary">${escapeHtml(item.name)}</div><div class="table-secondary">${escapeHtml(item.address || "Endereço não informado")}</div></td>
      <td>${escapeHtml(item.contracting_company || "—")}</td><td>${escapeHtml([item.city, item.state].filter(Boolean).join(" / ") || "—")}</td><td>${escapeHtml(item.manager || "—")}</td>
      <td>${statusBadge(item.is_active ? ({ active: "Ativa", paused: "Pausada", completed: "Concluída" }[item.status] || "Ativa") : "Inativa", item.is_active ? (item.status === "active" ? "success" : "warning") : "neutral")}</td>
      <td><div class="table-actions"><button class="small-button" data-edit="${item.id}">Editar</button><button class="small-button" data-toggle="${item.id}">${item.is_active ? "Desativar" : "Ativar"}</button></div></td></tr>`).join("") ||
      '<tr><td colspan="6" class="empty-state"><strong>Nenhuma obra encontrada</strong>Altere a pesquisa ou cadastre uma obra.</td></tr>';
  };
  draw();
  container.querySelector("#worksite-search").addEventListener("input", draw);
  container.querySelector("#worksite-status").addEventListener("change", draw);
  container.querySelector("#add-worksite").addEventListener("click", () => {
    openModal("Cadastrar obra", worksiteForm(), async (form) => {
      const { error: saveError } = await client.from("worksites").insert(formValues(form));
      if (saveError) throw saveError;
      await renderWorksites(container, client);
    });
  });
  tbody.addEventListener("click", async (event) => {
    const editId = event.target.closest("[data-edit]")?.dataset.edit;
    const toggleId = event.target.closest("[data-toggle]")?.dataset.toggle;
    if (editId) {
      const worksite = rows.find((item) => item.id === editId);
      openModal("Editar obra", worksiteForm(worksite), async (form) => {
        const { error: saveError } = await client.from("worksites").update(formValues(form)).eq("id", editId);
        if (saveError) throw saveError;
        await renderWorksites(container, client);
      });
    } else if (toggleId) {
      const worksite = rows.find((item) => item.id === toggleId);
      const { error: toggleError } = await client.from("worksites").update({ is_active: !worksite.is_active }).eq("id", toggleId);
      if (toggleError) throw toggleError;
      await renderWorksites(container, client);
    }
  });
}
