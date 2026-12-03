/* Aba Acessos (só administradores): quem edita, quem vê o cronograma.
   Grava em acessos/{e-mail}; as regras do Firestore só aceitam a gravação de um administrador. */
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const fData = (t) => (t && typeof t.toDate === "function" ? t.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

export async function montar(ses) {
  const C = await import("../firebase/conta.js");
  const tab = document.getElementById("acessosTab"), res = document.getElementById("acessosRes"), f = document.getElementById("fAcesso");
  if (!tab || !f) return;
  const opcoes = (sel) => Object.entries(C.PAPEIS).map(([k, n]) => `<option value="${k}"${k === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
  f.elements.papel.innerHTML = opcoes("editor");

  async function listar() {
    let lista;
    try { lista = await C.listarAcessos(); }
    catch (e) { tab.innerHTML = `<p class="erro">Não foi possível ler os acessos: ${esc(e.message)}. Confira se as regras novas do Firestore foram publicadas.</p>`; return; }
    tab.innerHTML = `<table class="ciclos"><thead><tr><th>E-mail</th><th>Nome</th><th>Acesso</th><th>Alterado por</th><th>Em</th><th></th></tr></thead><tbody>${lista.map((a) => {
      const eu = a.email === ses.email;
      return `<tr data-email="${esc(a.email)}"><td>${esc(a.email)}${eu ? ` <span class="tag">você</span>` : ""}</td><td><input class="acessoNome" data-nome value="${esc(a.nome || "")}" maxlength="80" placeholder="—" aria-label="Nome de ${esc(a.email)}"></td>
        <td><select data-papel${eu ? " disabled title=\"Você não pode tirar o seu próprio acesso de administrador\"" : ""}>${opcoes(a.papel)}</select></td>
        <td>${esc(a.por || "—")}</td><td>${fData(a.em)}</td>
        <td>${eu ? "" : `<button class="btn" data-del title="Remover acesso">✕</button>`}</td></tr>`; }).join("")}</tbody></table>`;
    tab.querySelectorAll("[data-papel]").forEach((s) => (s.onchange = async () => {
      const tr = s.closest("tr"), a = lista.find((x) => x.email === tr.dataset.email);
      try { await C.salvarAcesso(a.email, s.value, a.nome); res.innerHTML = `<span class="ok">${esc(a.email)}: ${esc(C.PAPEIS[s.value])}.</span>`; listar(); }
      catch (e) { res.innerHTML = `<span class="erro">Não salvo: ${esc(e.message)}</span>`; s.value = a.papel; }
    }));
    tab.querySelectorAll("[data-nome]").forEach((inp) => (inp.onchange = async () => {
      const a = lista.find((x) => x.email === inp.closest("tr").dataset.email), nome = inp.value.trim();
      try { await C.salvarAcesso(a.email, a.papel, nome); res.innerHTML = `<span class="ok">Nome de ${esc(a.email)} salvo.</span>`; listar(); }
      catch (e) { res.innerHTML = `<span class="erro">Não salvo: ${esc(e.message)}</span>`; inp.value = a.nome || ""; }
    }));
    tab.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
      const email = b.closest("tr").dataset.email;
      if (!confirm(`Remover o acesso de ${email}? A pessoa continua vendo o Painel, como qualquer visitante.`)) return;
      try { await C.removerAcesso(email); res.innerHTML = `<span class="ok">Acesso de ${esc(email)} removido.</span>`; listar(); }
      catch (e) { res.innerHTML = `<span class="erro">Não removido: ${esc(e.message)}</span>`; }
    }));
  }

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = f.elements.email.value.trim().toLowerCase(), papel = f.elements.papel.value, nome = f.elements.nome.value.trim();
    try {
      await C.salvarAcesso(email, papel, nome);
      res.innerHTML = `<span class="ok">${esc(email)} cadastrado: ${esc(C.PAPEIS[papel])}.</span> Peça para a pessoa abrir o painel, clicar em <b>Entrar › Primeiro acesso</b>, criar a senha com este e-mail e confirmar pelo link que chega na caixa de entrada.`;
      f.reset(); f.elements.papel.value = "editor"; listar();
    } catch (err) { res.innerHTML = `<span class="erro">Não salvo: ${esc(err.message)}</span>`; }
  });
  listar();
}
