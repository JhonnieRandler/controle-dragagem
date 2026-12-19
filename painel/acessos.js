/* Aba Acessos (só administradores).
   - Pedidos de acesso (solicitacoes/{e-mail}), ao vivo: aceitar grava o acesso; recusar só responde.
   - Todos os e-mails: quem já entrou no painel (usuarios/{e-mail}) + quem tem acesso cadastrado (acessos/{e-mail}).
     O acesso de cada um muda na própria linha; "Só o Painel" remove o acesso.
   As regras do Firestore só aceitam estas gravações de um administrador. */
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const fData = (t) => (t && typeof t.toDate === "function" ? t.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : 0);
const SEM = "";                                         // valor do select para "só o Painel" (sem documento em acessos)

export async function montar(ses) {
  const C = await import("../firebase/conta.js");
  const tab = document.getElementById("acessosTab"), res = document.getElementById("acessosRes"), f = document.getElementById("fAcesso");
  const elPed = document.getElementById("pedidosTab");
  if (!tab || !f) return;
  const opcoes = (sel, comSem) => (comSem ? `<option value="${SEM}"${!sel ? " selected" : ""}>Só o Painel (sem acesso)</option>` : "")
    + Object.entries(C.PAPEIS).map(([k, n]) => `<option value="${k}"${k === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
  f.elements.papel.innerHTML = opcoes("editor");
  const ok = (h) => (res.innerHTML = `<span class="ok">${h}</span>`), erro = (h) => (res.innerHTML = `<span class="erro">${h}</span>`);

  /* ---------- pedidos de acesso (ao vivo) ---------- */
  let pedidos = [];
  const badge = () => {
    const n = pedidos.filter((p) => p.status === "pendente").length, b = document.querySelector('#abas [data-t="acessos"]');
    if (b) b.innerHTML = `Acessos${n ? ` <span class="badge" title="${n} pedido(s) de acesso aguardando">${n}</span>` : ""}`;
  };
  function desenharPedidos() {
    badge();
    if (!elPed) return;
    const pend = pedidos.filter((p) => p.status === "pendente").sort((a, b) => ms(a.em) - ms(b.em));
    const resp = pedidos.filter((p) => p.status !== "pendente").sort((a, b) => ms(b.respondido) - ms(a.respondido)).slice(0, 8);
    elPed.innerHTML = (pend.length ? `<table class="ciclos pedidos"><thead><tr><th>Quem pede</th><th>Acesso pedido</th><th>Motivo</th><th>Pedido em</th><th>Liberar como</th><th></th></tr></thead><tbody>${pend.map((p) => `
      <tr data-email="${esc(p.email)}"><td><b>${esc(p.nome || "—")}</b><br><span class="sub">${esc(p.email)}</span></td>
        <td>${esc(C.PAPEIS[p.papel] || p.papel)}</td><td class="motivo">${esc(p.motivo || "—")}</td><td>${fData(p.em)}</td>
        <td><select data-papel>${opcoes(p.papel)}</select></td>
        <td class="acoesLinha"><button class="btn primary" data-aceitar>Aceitar</button><button class="btn" data-recusar>Recusar</button></td></tr>`).join("")}</tbody></table>`
      : `<p class="sub">Nenhum pedido aguardando.</p>`)
      + (resp.length ? `<details class="respondidos"><summary>Respondidos recentemente (${resp.length})</summary><ul>${resp.map((p) =>
        `<li><b>${esc(p.nome || p.email)}</b> — ${esc(C.PAPEIS[p.papel] || p.papel)}: <span class="${p.status === "aceita" ? "ok" : "erro"}">${p.status === "aceita" ? "aceito" : "recusado"}</span> por ${esc(p.por || "—")} em ${fData(p.respondido)}${p.resposta ? ` · “${esc(p.resposta)}”` : ""}</li>`).join("")}</ul></details>` : "");
    elPed.querySelectorAll("tr[data-email]").forEach((tr) => {
      const p = pedidos.find((x) => x.email === tr.dataset.email), sel = tr.querySelector("[data-papel]");
      const responder = async (aceitar, botao) => {
        let resposta = null;
        if (!aceitar) { resposta = prompt(`Recusar o pedido de ${p.email}?\nSe quiser, escreva o motivo (a pessoa vê):`, ""); if (resposta === null) return; }
        tr.querySelectorAll("button").forEach((b) => (b.disabled = true)); botao.textContent = aceitar ? "Aceitando…" : "Recusando…";
        try {
          await C.responderPedido(p.email, aceitar, sel.value, p.nome, resposta);
          aceitar ? ok(`${esc(p.email)} agora tem acesso: ${esc(C.PAPEIS[sel.value])}. Basta a pessoa recarregar o painel.`) : ok(`Pedido de ${esc(p.email)} recusado.`);
          listar();
        } catch (e) { erro(`Não foi possível responder: ${esc(e.message)}`); tr.querySelectorAll("button").forEach((b) => (b.disabled = false)); botao.textContent = aceitar ? "Aceitar" : "Recusar"; }
      };
      tr.querySelector("[data-aceitar]").onclick = (e) => responder(true, e.currentTarget);
      tr.querySelector("[data-recusar]").onclick = (e) => responder(false, e.currentTarget);
    });
  }
  C.ouvirPedidos((l) => { pedidos = l; desenharPedidos(); listar(); },
    (e) => { if (elPed) elPed.innerHTML = `<p class="erro">Não foi possível ler os pedidos: ${esc(e.message)} Confira se as regras novas do Firestore foram publicadas.</p>`; });

  /* ---------- todos os e-mails ---------- */
  async function listar() {
    let acessos, usuarios;
    try { [acessos, usuarios] = await Promise.all([C.listarAcessos(), C.listarUsuarios().catch(() => null)]); }
    catch (e) { tab.innerHTML = `<p class="erro">Não foi possível ler os acessos: ${esc(e.message)} Confira se as regras novas do Firestore foram publicadas.</p>`; return; }
    const porEmail = new Map();
    for (const u of usuarios || []) porEmail.set(u.email, { email: u.email, usuario: u });
    for (const a of acessos) porEmail.set(a.email, { ...(porEmail.get(a.email) || { email: a.email }), acesso: a });
    for (const p of pedidos) if (porEmail.has(p.email)) porEmail.get(p.email).pedido = p;
    const ordem = { admin: 0, editor: 1, gerente: 2, cronograma: 3, producao: 4 };
    const lista = [...porEmail.values()].sort((a, b) => (ordem[a.acesso?.papel] ?? 5) - (ordem[b.acesso?.papel] ?? 5) || a.email.localeCompare(b.email));
    const nSem = lista.filter((l) => !l.acesso).length;
    tab.innerHTML = (usuarios ? "" : `<p class="aviso">A lista de quem já entrou ainda não pôde ser lida (publique as regras novas do Firestore). Por enquanto aparecem só os e-mails com acesso.</p>`)
      + `<p class="sub">${lista.length} e-mail(s): ${lista.length - nSem} com acesso · ${nSem} só com o Painel.</p>`
      + `<table class="ciclos"><thead><tr><th>E-mail</th><th>Nome</th><th>Acesso</th><th>Último acesso</th><th>Acesso alterado por</th><th></th></tr></thead><tbody>${lista.map((l) => {
      const a = l.acesso, u = l.usuario, eu = l.email === ses.email;
      const foto = u?.foto ? `<img class="contaFoto" src="${esc(u.foto)}" alt="" referrerpolicy="no-referrer">` : `<span class="contaFoto vazia"></span>`;
      const tags = (eu ? ` <span class="tag">você</span>` : "") + (l.pedido?.status === "pendente" ? ` <span class="tag warn">pediu acesso</span>` : "");
      return `<tr data-email="${esc(l.email)}"${a ? "" : ` class="semAcesso"`}><td><span class="usuEmail">${foto}${esc(l.email)}</span>${tags}</td>
        <td><input class="acessoNome" data-nome value="${esc(a?.nome || "")}" maxlength="80" placeholder="${esc(u?.nome || "—")}" aria-label="Nome de ${esc(l.email)}"></td>
        <td><select data-papel${eu ? " disabled title=\"Você não pode tirar o seu próprio acesso de administrador\"" : ""}>${opcoes(a?.papel || SEM, true)}</select></td>
        <td>${u ? fData(u.ultimo) : usuarios ? `<span class="sub">nunca entrou</span>` : "—"}</td>
        <td>${a ? `${esc(a.por || "—")}<br><span class="sub">${fData(a.em)}</span>` : "—"}</td>
        <td class="acoesLinha"><button class="btn primary" data-salvar hidden>Salvar</button><button class="btn" data-desfazer hidden>Desfazer</button></td></tr>`; }).join("")}</tbody></table>`;
    // edição na própria linha: ao mudar nome ou acesso aparecem Salvar e Desfazer
    tab.querySelectorAll("tr[data-email]").forEach((tr) => {
      const l = lista.find((x) => x.email === tr.dataset.email), a = l.acesso, inp = tr.querySelector("[data-nome]"), sel = tr.querySelector("[data-papel]");
      const bS = tr.querySelector("[data-salvar]"), bD = tr.querySelector("[data-desfazer]");
      const papel0 = a?.papel || SEM, nome0 = a?.nome || "";
      const mudou = () => sel.value !== papel0 || (sel.value !== SEM && inp.value.trim() !== nome0);
      const atualizar = () => { const m = mudou(); bS.hidden = bD.hidden = !m; tr.classList.toggle("alterada", m); inp.disabled = sel.value === SEM; };
      atualizar();
      inp.oninput = atualizar; sel.onchange = () => { if (sel.value !== SEM && !inp.value.trim() && l.usuario?.nome) inp.value = l.usuario.nome; atualizar(); };
      inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (mudou()) bS.click(); } if (e.key === "Escape") bD.click(); };
      bD.onclick = () => { inp.value = nome0; sel.value = papel0; atualizar(); };
      bS.onclick = async () => {
        const papel = sel.value, nome = inp.value.trim();
        if (papel === SEM && !confirm(`Remover o acesso de ${l.email}? A pessoa continua vendo o Painel, como qualquer visitante.`)) return;
        bS.disabled = true; bS.textContent = "Salvando…";
        try {
          if (papel === SEM) { await C.removerAcesso(l.email); ok(`Acesso de ${esc(l.email)} removido: agora vê só o Painel.`); }
          else { await C.salvarAcesso(l.email, papel, nome); ok(`${esc(l.email)} salvo: ${esc(C.PAPEIS[papel])}${nome ? ` · ${esc(nome)}` : ""}.`); }
          listar();
        } catch (e) { erro(`Não salvo: ${esc(e.message)}`); bS.disabled = false; bS.textContent = "Salvar"; }
      };
    });
  }

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = f.elements.email.value.trim().toLowerCase(), papel = f.elements.papel.value, nome = f.elements.nome.value.trim();
    try {
      await C.salvarAcesso(email, papel, nome);
      ok(`${esc(email)} cadastrado: ${esc(C.PAPEIS[papel])}.</span> Peça para a pessoa abrir o painel e clicar em <b>Entrar</b> com a conta Google deste e-mail.<span>`);
      f.reset(); f.elements.papel.value = "editor"; listar();
    } catch (err) { erro(`Não salvo: ${esc(err.message)}`); }
  });
  listar();
}
