/* Botão Entrar / conta no topo e a janela de login com o Google.
   O botão é o oficial do Google (accounts.google.com/gsi/client), baixado só quando alguém clica em
   Entrar; o módulo de login do Firebase (firebase/conta.js) só vem para quem clica ou já entrou antes
   neste navegador. Entrar e sair recarregam a página no modo certo. */
const MARCA_CONTA = "dragagem.conta";                 // mesma chave em painel/iniciar.js
const marcar = (sim) => { try { sim ? localStorage.setItem(MARCA_CONTA, "1") : localStorage.removeItem(MARCA_CONTA); } catch (e) {} };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const fb = () => import("../firebase/conta.js");
const NOME_PAPEL = { admin: "administrador", editor: "editor", cronograma: "vê o cronograma" };
const GSI_URL = "https://accounts.google.com/gsi/client";

const ERROS = {
  "auth/network-request-failed": "Sem conexão com o servidor de login.",
  "auth/operation-not-allowed": "O login com o Google não está ativado no Firebase (Authentication › Método de login).",
  "auth/invalid-credential": "O Google não confirmou o login. Tente de novo.",
  "auth/user-disabled": "Esta conta foi desativada no Firebase.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  "permission-denied": "Sem permissão para esta alteração.",
};
const msgErro = (e) => ERROS[e?.code] || e?.message || String(e);

const HTML = `
<dialog id="dlgConta" class="dlgConta">
  <form id="fConta" method="dialog">
    <div class="head"><h2 id="contaTit">Entrar</h2><button class="btn" value="x" formnovalidate aria-label="Fechar">×</button></div>
    <p class="sub" id="contaSub"></p>
    <div id="gBotao" class="gBotao"></div>
    <label data-c="nome">Seu nome <input name="nome" maxlength="80" autocomplete="name"></label>
    <div class="resImp" id="contaRes" role="status"></div>
    <div class="acoes" style="justify-content:flex-end"><button class="btn primary" id="btnContaOk" value="ok">Salvar</button></div>
  </form>
</dialog>`;

let gsi = null;                                           // carrega o script do Google uma vez só
const carregarGsi = () => gsi || (gsi = new Promise((ok, erro) => {
  if (window.google?.accounts?.id) return ok(window.google.accounts.id);
  const s = document.createElement("script");
  s.src = GSI_URL; s.async = true;
  s.onload = () => (window.google?.accounts?.id ? ok(window.google.accounts.id) : erro(new Error("botão do Google indisponível")));
  s.onerror = () => { gsi = null; erro(new Error("não foi possível falar com accounts.google.com (rede ou bloqueador)")); };
  document.head.appendChild(s);
}));

export function montar(ses, { comV = (u) => u } = {}) {
  const el = document.getElementById("conta");
  if (!el) return;
  if (ses.papel === "admin") import(comV("./acessos.js")).then((m) => m.montar(ses)).catch((e) => console.error(e));
  document.body.insertAdjacentHTML("beforeend", HTML);
  const dlg = document.getElementById("dlgConta"), f = document.getElementById("fConta"), res = document.getElementById("contaRes");
  const btnOk = document.getElementById("btnContaOk"), gBotao = document.getElementById("gBotao"), lbNome = f.querySelector('[data-c="nome"]');

  async function abrirEntrar() {
    document.getElementById("contaTit").textContent = "Entrar";
    document.getElementById("contaSub").textContent = "Entre com a sua conta Google. O Painel é aberto a todos; o login libera as abas de quem tem acesso (o administrador cadastra o seu e-mail na aba Acessos).";
    lbNome.hidden = true; btnOk.hidden = true; gBotao.hidden = false; res.textContent = "Carregando o botão do Google…";
    if (!dlg.open) dlg.showModal();
    try {
      const [id, C] = await Promise.all([carregarGsi(), fb()]);
      id.initialize({
        client_id: C.GOOGLE_CLIENT_ID, ux_mode: "popup", auto_select: false, cancel_on_tap_outside: true, itp_support: true,
        callback: async (r) => {
          res.textContent = "Entrando…";
          try { await C.entrarComGoogle(r.credential); marcar(true); location.reload(); }
          catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
        },
      });
      gBotao.innerHTML = "";
      const escuro = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      id.renderButton(gBotao, { type: "standard", theme: escuro ? "filled_black" : "outline", size: "large", text: "signin_with", shape: "pill", locale: "pt-BR", width: 280 });
      res.textContent = "";
    } catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
  }

  function abrirPerfil() {
    document.getElementById("contaTit").textContent = "Seu nome";
    document.getElementById("contaSub").textContent = "Como você aparece na lista de acessos.";
    lbNome.hidden = false; btnOk.hidden = false; gBotao.hidden = true; res.textContent = "";
    f.elements.nome.value = ses.nome || ses.nomeGoogle || "";
    if (!dlg.open) dlg.showModal();
    f.elements.nome.focus();
  }

  f.addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "ok") return;
    e.preventDefault();
    btnOk.disabled = true; res.textContent = "Salvando…";
    try { await (await fb()).salvarMeuNome(f.elements.nome.value); location.reload(); }
    catch (err) { res.innerHTML = `<span class="erro">${esc(msgErro(err))}</span>`; }
    finally { btnOk.disabled = false; }
  });

  const sair = async () => {
    try { window.google?.accounts?.id?.disableAutoSelect(); await (await fb()).sair(); }
    finally { marcar(false); location.reload(); }
  };

  // ---------- topo da página ----------
  if (!ses.email) {
    el.innerHTML = `<button class="btn" id="btnEntrar">Entrar</button>`;
    document.getElementById("btnEntrar").onclick = abrirEntrar;
    return;
  }
  const papel = ses.papel ? NOME_PAPEL[ses.papel] : "sem acesso extra";
  const foto = ses.foto ? `<img class="contaFoto" src="${esc(ses.foto)}" alt="" referrerpolicy="no-referrer">` : "";
  el.innerHTML = `<button class="lnk contaEu" id="btnPerfil" title="${esc(ses.email)}${ses.papel ? " — clique para mudar seu nome" : " — peça ao administrador para cadastrar este e-mail na aba Acessos"}">${foto}<span class="contaNome">${esc(ses.nome || ses.email)}</span><b class="contaPapel">${esc(papel)}</b></button>`
    + `<button class="btn" id="btnSair">Sair</button>`;
  document.getElementById("btnSair").onclick = sair;
  document.getElementById("btnPerfil").onclick = () => { if (ses.papel) abrirPerfil(); };
}
