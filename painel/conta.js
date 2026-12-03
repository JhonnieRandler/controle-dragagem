/* Botão Entrar / Sair no topo e a janela de login (e-mail e senha).
   O módulo de login do Firebase (firebase/conta.js) só é baixado quando alguém clica em Entrar
   ou já entrou antes neste navegador. Entrar e sair recarregam a página no modo certo. */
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
};
const msgErro = (e) => ERROS[e?.code] || e?.message || String(e);

const HTML = `
<dialog id="dlgConta" class="dlgConta">
  <form id="fConta" method="dialog">
    <div class="head"><h2 id="contaTit">Entrar</h2><button class="btn" value="x" formnovalidate aria-label="Fechar">×</button></div>
    <p class="sub" id="contaSub">Acesso para quem edita os dados ou acompanha o cronograma. O Painel é aberto a todos.</p>
    <label>E-mail <input type="email" name="email" autocomplete="username" required></label>
    <label id="lbSenha">Senha <input type="password" name="senha" autocomplete="current-password" minlength="6"></label>
    <label id="lbSenha2" hidden>Repita a senha <input type="password" name="senha2" autocomplete="new-password"></label>
    <div class="resImp" id="contaRes" role="status"></div>
    <div class="acoes" style="justify-content:flex-end"><button class="btn primary" id="btnContaOk" value="ok">Entrar</button></div>
    <div class="links">
      <button type="button" class="lnk" data-m="entrar">Entrar</button>
      <button type="button" class="lnk" data-m="criar">Primeiro acesso (criar senha)</button>
      <button type="button" class="lnk" data-m="esqueci">Esqueci a senha</button>
    </div>
  </form>
</dialog>`;

const MODOS = {
  entrar: { tit: "Entrar", ok: "Entrar", sub: "Acesso para quem edita os dados ou acompanha o cronograma. O Painel é aberto a todos." },
  criar: { tit: "Primeiro acesso", ok: "Criar senha", sub: "Crie sua senha com o e-mail que o administrador cadastrou. Enviaremos um link para confirmar o e-mail; o acesso só vale depois da confirmação." },
  esqueci: { tit: "Esqueci a senha", ok: "Enviar link", sub: "Enviaremos um link para criar uma senha nova." },
};

export function montar(ses, { comV = (u) => u } = {}) {
  const el = document.getElementById("conta");
  if (!el) return;
  if (ses.papel === "admin") import(comV("./acessos.js")).then((m) => m.montar(ses)).catch((e) => console.error(e));
  document.body.insertAdjacentHTML("beforeend", HTML);
  const dlg = document.getElementById("dlgConta"), f = document.getElementById("fConta"), res = document.getElementById("contaRes");
  let modo = "entrar";
  const definirModo = (m) => {
    modo = m; const M = MODOS[m];
    document.getElementById("contaTit").textContent = M.tit; document.getElementById("contaSub").textContent = M.sub;
    document.getElementById("btnContaOk").textContent = M.ok;
    document.getElementById("lbSenha").hidden = m === "esqueci";
    document.getElementById("lbSenha2").hidden = m !== "criar";
    f.elements.senha.autocomplete = m === "criar" ? "new-password" : "current-password";
    f.querySelectorAll("[data-m]").forEach((b) => (b.hidden = b.dataset.m === m));
    res.textContent = "";
  };
  f.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => definirModo(b.dataset.m)));

  f.addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    const email = f.elements.email.value.trim(), senha = f.elements.senha.value, btn = document.getElementById("btnContaOk");
    if (!email) return;
    if (modo !== "esqueci" && !senha) { res.innerHTML = `<span class="erro">Informe a senha.</span>`; return; }
    if (modo === "criar" && senha.length < 8) { res.innerHTML = `<span class="erro">Use pelo menos 8 caracteres.</span>`; return; }
    if (modo === "criar" && senha !== f.elements.senha2.value) { res.innerHTML = `<span class="erro">As senhas não conferem.</span>`; return; }
    btn.disabled = true; res.textContent = "Aguarde…";
    try {
      const C = await fb();
      if (modo === "entrar") { await C.entrar(email, senha); marcar(true); location.reload(); return; }
      if (modo === "criar") {
        await C.criarConta(email, senha); marcar(true);
        res.innerHTML = `<span class="ok">Senha criada.</span> Enviamos um link de confirmação para <b>${esc(email)}</b> (confira também o lixo eletrônico). Depois de abrir o link, clique em <b>Já confirmei</b>.`;
        btn.textContent = "Já confirmei"; btn.onclick = (ev) => { ev.preventDefault(); location.reload(); };
        return;
      }
      await C.trocarSenha(email);
      res.innerHTML = `<span class="ok">Se este e-mail tiver acesso, o link chega em instantes.</span>`;
    } catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
    finally { btn.disabled = false; }
  });

  const sair = async () => { try { await (await fb()).sair(); } finally { marcar(false); location.reload(); } };
  if (!ses.email) {
    el.innerHTML = `<button class="btn" id="btnEntrar">Entrar</button>`;
    document.getElementById("btnEntrar").onclick = () => { definirModo("entrar"); dlg.showModal(); f.elements.email.focus(); };
    return;
  }
  const papel = ses.papel ? NOME_PAPEL[ses.papel] : ses.verificado ? "sem acesso extra" : "e-mail não confirmado";
  el.innerHTML = `<span class="contaEu" title="${esc(ses.email)}">${esc(ses.email)} · <b>${esc(papel)}</b></span>`
    + (!ses.verificado ? `<button class="btn" id="btnReenviar" title="Reenvia o link de confirmação">Reenviar confirmação</button><button class="btn" id="btnJaConfirmei">Já confirmei</button>` : "")
    + `<button class="btn" id="btnSair">Sair</button>`;
  document.getElementById("btnSair").onclick = sair;
  if (!ses.verificado) {
    document.getElementById("btnJaConfirmei").onclick = () => location.reload();
    document.getElementById("btnReenviar").onclick = async (e) => {
      try { await (await fb()).reenviarConfirmacao(); e.target.textContent = "Link enviado"; e.target.disabled = true; }
      catch (err) { alert(msgErro(err)); }
    };
  }
}
