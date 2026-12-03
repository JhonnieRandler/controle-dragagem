/* Botão Entrar / conta no topo e a janela de login (e-mail e senha).
   O módulo de login do Firebase (firebase/conta.js) só é baixado quando alguém clica em Entrar,
   já entrou antes neste navegador ou abriu um link de e-mail. Entrar e sair recarregam a página.

   Também trata os links dos e-mails do Firebase quando o console aponta a "URL de ação" para o
   painel (?mode=verifyEmail|resetPassword&oobCode=…): confirma o e-mail ou pede a senha nova aqui. */
const MARCA_CONTA = "dragagem.conta";                 // mesma chave em painel/iniciar.js
const marcar = (sim) => { try { sim ? localStorage.setItem(MARCA_CONTA, "1") : localStorage.removeItem(MARCA_CONTA); } catch (e) {} };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const fb = () => import("../firebase/conta.js");
const NOME_PAPEL = { admin: "administrador", editor: "editor", cronograma: "vê o cronograma" };

const ERROS = {
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/invalid-email": "E-mail inválido.",
  "auth/email-already-in-use": "Este e-mail já tem senha. Use Entrar, ou Esqueci a senha.",
  "auth/weak-password": "Senha fraca: use pelo menos 8 caracteres.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  "auth/network-request-failed": "Sem conexão com o servidor de login.",
  "auth/operation-not-allowed": "O login por e-mail e senha não está ativado no Firebase (Authentication › Sign-in method).",
  "auth/missing-password": "Informe a senha.",
  "auth/configuration-not-found": "O login ainda não foi ativado no Firebase (console › Authentication › Começar › E-mail/senha).",
  "auth/invalid-action-code": "Este link já foi usado ou não vale mais. Peça um novo.",
  "auth/expired-action-code": "Este link expirou. Peça um novo.",
  "permission-denied": "Sem permissão para esta alteração.",
};
const msgErro = (e) => ERROS[e?.code] || e?.message || String(e);

const HTML = `
<dialog id="dlgConta" class="dlgConta">
  <form id="fConta" method="dialog">
    <div class="head"><h2 id="contaTit">Entrar</h2><button class="btn" value="x" formnovalidate aria-label="Fechar">×</button></div>
    <p class="sub" id="contaSub"></p>
    <label data-c="email">E-mail <input type="email" name="email" autocomplete="username"></label>
    <label data-c="nome">Seu nome <input name="nome" maxlength="80" autocomplete="name"></label>
    <label data-c="senha">Senha <input type="password" name="senha" autocomplete="current-password"></label>
    <label data-c="senha2">Repita a senha <input type="password" name="senha2" autocomplete="new-password"></label>
    <div class="resImp" id="contaRes" role="status"></div>
    <div class="acoes" style="justify-content:flex-end">
      <button type="button" class="btn" data-a="sair">Usar outra conta</button>
      <button type="button" class="btn" data-a="reenviar">Reenviar link</button>
      <button class="btn primary" id="btnContaOk" value="ok">Entrar</button>
    </div>
    <div class="links">
      <button type="button" class="lnk" data-m="entrar">Entrar</button>
      <button type="button" class="lnk" data-m="criar">Primeiro acesso (criar senha)</button>
      <button type="button" class="lnk" data-m="esqueci">Esqueci a senha</button>
    </div>
  </form>
</dialog>`;

const AJUDA_LINK = "O e-mail costuma cair no lixo eletrônico. Se o link não abrir na rede da empresa, abra-o no celular: a confirmação vale para qualquer aparelho.";
const MODOS = {
  entrar: { tit: "Entrar", ok: "Entrar", c: ["email", "senha"], links: true,
    sub: "Acesso para quem edita os dados ou acompanha o cronograma. O Painel é aberto a todos." },
  criar: { tit: "Primeiro acesso", ok: "Criar senha", c: ["email", "senha", "senha2"], links: true,
    sub: "Crie sua senha com o e-mail que o administrador cadastrou. Enviaremos um link para confirmar o e-mail; o acesso só vale depois da confirmação." },
  esqueci: { tit: "Esqueci a senha", ok: "Enviar link", c: ["email"], links: true, sub: "Enviaremos um link para criar uma senha nova. " + AJUDA_LINK },
  confirmar: { tit: "Confirme seu e-mail", ok: "Já confirmei", c: [], a: ["sair", "reenviar"], sub: "" },
  perfil: { tit: "Seu nome", ok: "Salvar", c: ["nome"], sub: "Como você aparece na lista de acessos." },
  novaSenha: { tit: "Criar senha nova", ok: "Salvar senha", c: ["senha", "senha2"], sub: "" },
};

export function montar(ses, { comV = (u) => u } = {}) {
  const el = document.getElementById("conta");
  if (!el) return;
  if (ses.papel === "admin") import(comV("./acessos.js")).then((m) => m.montar(ses)).catch((e) => console.error(e));
  document.body.insertAdjacentHTML("beforeend", HTML);
  const dlg = document.getElementById("dlgConta"), f = document.getElementById("fConta"), res = document.getElementById("contaRes");
  const btnOk = document.getElementById("btnContaOk");
  let modo = "entrar", codigo = null;
  const abrir = (m, sub) => {
    modo = m; const M = MODOS[m];
    document.getElementById("contaTit").textContent = M.tit;
    document.getElementById("contaSub").innerHTML = sub ?? esc(M.sub);
    btnOk.textContent = M.ok; btnOk.hidden = false;
    f.querySelectorAll("[data-c]").forEach((l) => (l.hidden = !M.c.includes(l.dataset.c)));
    f.querySelectorAll("[data-a]").forEach((b) => (b.hidden = !(M.a || []).includes(b.dataset.a)));
    f.querySelector(".links").hidden = !M.links;
    f.querySelectorAll("[data-m]").forEach((b) => (b.hidden = b.dataset.m === m));
    f.elements.senha.autocomplete = m === "entrar" ? "current-password" : "new-password";
    res.textContent = "";
    if (!dlg.open) dlg.showModal();
    (f.querySelector("label:not([hidden]) input") || btnOk).focus();
  };
  const textoConfirmar = (email) => `Enviamos um link de confirmação para <b>${esc(email)}</b>. Abra o link e volte aqui — a página libera o acesso sozinha. ${esc(AJUDA_LINK)}`;
  f.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => abrir(b.dataset.m)));

  const sair = async () => { try { await (await fb()).sair(); } finally { marcar(false); location.replace(location.pathname + location.hash); } };
  f.querySelector('[data-a="sair"]').onclick = sair;
  f.querySelector('[data-a="reenviar"]').onclick = async (e) => {
    try { await (await fb()).reenviarConfirmacao(); e.target.textContent = "Link reenviado"; e.target.disabled = true; }
    catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
  };
  // e-mail confirmado (aqui, em outra aba ou no celular): renova o login e recarrega já com o acesso
  const conferirConfirmacao = async (avisar) => {
    const ok = await (await fb()).atualizarConfirmacao().catch(() => false);
    if (ok) { marcar(true); location.reload(); return true; }
    if (avisar) res.innerHTML = `<span class="erro">Ainda não consta a confirmação.</span> Abra o link do e-mail (veja o lixo eletrônico) e tente de novo.`;
    return false;
  };

  f.addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    const v = (k) => f.elements[k].value, email = v("email").trim();
    const M = MODOS[modo];
    if (M.c.includes("email") && !email) { res.innerHTML = `<span class="erro">Informe o e-mail.</span>`; return; }
    if (M.c.includes("senha") && !v("senha")) { res.innerHTML = `<span class="erro">Informe a senha.</span>`; return; }
    if (M.c.includes("senha2") && v("senha").length < 8) { res.innerHTML = `<span class="erro">Use pelo menos 8 caracteres.</span>`; return; }
    if (M.c.includes("senha2") && v("senha") !== v("senha2")) { res.innerHTML = `<span class="erro">As senhas não conferem.</span>`; return; }
    btnOk.disabled = true; res.textContent = "Aguarde…";
    try {
      const C = await fb();
      if (modo === "entrar") { await C.entrar(email, v("senha")); marcar(true); location.reload(); return; }
      if (modo === "criar") { await C.criarConta(email, v("senha")); marcar(true); abrir("confirmar", textoConfirmar(email)); return; }
      if (modo === "esqueci") { await C.trocarSenha(email); res.innerHTML = `<span class="ok">Se este e-mail tiver cadastro, o link chega em instantes.</span>`; return; }
      if (modo === "confirmar") { await conferirConfirmacao(true); return; }
      if (modo === "perfil") { await C.salvarMeuNome(v("nome")); location.reload(); return; }
      if (modo === "novaSenha") {
        await C.definirNovaSenha(codigo, v("senha"));
        abrir("entrar"); f.elements.email.value = document.getElementById("contaTit").dataset.email || "";
        res.innerHTML = `<span class="ok">Senha alterada.</span> Entre com a senha nova.`;
      }
    } catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
    finally { btnOk.disabled = false; }
  });

  // ---------- link do e-mail aberto no painel ----------
  const q = new URLSearchParams(location.search), acao = q.get("mode"), oob = q.get("oobCode");
  if (acao && oob) {
    history.replaceState(null, "", location.pathname + location.hash);      // tira o código da barra de endereço
    tratarLink(acao, oob);
  }
  async function tratarLink(acao, oob) {
    try {
      const C = await fb();
      if (acao === "verifyEmail") {
        await C.confirmarEmailComCodigo(oob);
        if (ses.email && !ses.verificado) { await conferirConfirmacao(false); return; }   // mesmo navegador: já libera
        abrir("entrar", `<span class="ok">E-mail confirmado.</span> Entre com seu e-mail e senha.`);
      } else if (acao === "resetPassword") {
        const email = await C.emailDoCodigoDeSenha(oob);
        codigo = oob; document.getElementById("contaTit").dataset.email = email;
        abrir("novaSenha", `Nova senha para <b>${esc(email)}</b> (pelo menos 8 caracteres).`);
      }
    } catch (err) { abrir("entrar", `<span class="erro">${esc(msgErro(err))}</span>`); }
  }

  // ---------- topo da página ----------
  if (!ses.email) {
    el.innerHTML = `<button class="btn" id="btnEntrar">Entrar</button>`;
    document.getElementById("btnEntrar").onclick = () => abrir("entrar");
    return;
  }
  if (!ses.verificado) {
    // ainda não vale como login: em vez de "logado", uma pendência para confirmar o e-mail
    el.innerHTML = `<button class="btn pend" id="btnPend" title="${esc(ses.email)}">⚠ Confirme seu e-mail</button>`;
    document.getElementById("btnPend").onclick = () => abrir("confirmar", textoConfirmar(ses.email));
    // ao voltar para a aba (depois de abrir o link no celular ou no e-mail), confere sozinho
    let conferindo = false;
    const aoVoltar = async () => { if (document.visibilityState !== "visible" || conferindo) return; conferindo = true; try { await conferirConfirmacao(false); } finally { conferindo = false; } };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return;
  }
  const papel = ses.papel ? NOME_PAPEL[ses.papel] : "sem acesso extra";
  el.innerHTML = `<button class="lnk contaEu" id="btnPerfil" title="${esc(ses.email)}${ses.papel ? " — clique para mudar seu nome" : ""}">${esc(ses.nome || ses.email)} · <b>${esc(papel)}</b></button>`
    + `<button class="btn" id="btnSair">Sair</button>`;
  document.getElementById("btnSair").onclick = sair;
  document.getElementById("btnPerfil").onclick = () => {
    if (!ses.papel) return;                         // sem documento de acesso não há nome a guardar
    abrir("perfil"); f.elements.nome.value = ses.nome || "";
  };
}
