/* Carregador do painel (index.html — página única).
   1. lê ao mesmo tempo a parte pública do Firestore (resumo + ciclos) e a sessão de login;
   2. pelo papel do usuário (firebase/conta.js) escolhe o modo:
        leitura     qualquer um (sem login ou sem acesso): só o Painel
        cronograma  Painel + aba Cronograma
        edicao      tudo (editor e admin; admin também vê a aba Acessos)
      e só então baixa a parte restrita (cronograma) e o código de edição;
   3. injeta o corpo (painel/corpo.html), carrega painel/app.js e os extras do modo.
   O modo só decide o que aparece: as regras do Firestore recusam no servidor qualquer leitura ou
   gravação sem o papel certo, mesmo que alguém altere a página pelo "inspecionar". */
import { ligarAnalytics } from "../firebase/firebase-init.js";
import * as DR from "../firebase/dragagem.js";

const V = new URL(import.meta.url).searchParams.get("v");            // versão (ver importmap no HTML)
const comV = (u) => (V ? `${u}?v=${V}` : u);
const script = (src) => new Promise((ok, erro) => {
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = () => erro(new Error("não foi possível carregar " + src));
  document.body.appendChild(s);
});
const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
// quem nunca entrou neste navegador não baixa o módulo de login (página pública mais leve)
const MARCA_CONTA = "dragagem.conta";                 // mesma chave em painel/conta.js
const jaEntrou = () => { try { return localStorage.getItem(MARCA_CONTA) === "1"; } catch (e) { return false; } };

async function lerSessao() {
  if (!jaEntrou()) return { email: null, papel: null, verificado: false };
  try { return await (await import("../firebase/conta.js")).sessao(); }
  catch (e) { console.warn("Login:", e); return { email: null, papel: null, verificado: false, erro: e }; }
}

async function iniciar() {
  // o esqueleto (painel/esqueleto.js) fica na tela até os dados chegarem
  const corpoP = fetch(comV("painel/corpo.html"), { cache: "no-cache" }).then((r) => r.text());
  const vigia = DR.vigiar();                 // tempo real: os dados já chegam pelos ouvintes do Firestore
  const [pub, ses] = await Promise.all([vigia.publico().catch((e) => ({ erro: e })), lerSessao()]);
  const edicao = ses.papel === "admin", verCron = edicao || ses.papel === "gestao";   // papel já normalizado (firebase/conta.js)
  document.body.dataset.modo = edicao ? "edicao" : verCron ? "cronograma" : "leitura";
  document.body.dataset.admin = ses.papel === "admin" ? "1" : "";
  window.SESSAO = ses;

  let d = null, erro = pub.erro || null;
  if (!erro && pub.principal && (verCron || edicao)) {
    try { d = await vigia.restrito({ cronograma: verCron }); }
    catch (e) { erro = e; console.warn("Firebase (parte restrita):", e); d = { ...pub, afericao: null, atividades: [] }; }
  } else if (!erro) d = { ...pub, afericao: null, atividades: [] };

  const doFirebase = d && d.ciclos.length > 0;
  if (doFirebase) DR.aplicarNoPainel(d, verCron);
  else {
    // reserva local: só os ciclos (o cronograma não fica em arquivo público)
    try { await script("dados_dragagem.js"); } catch (e) { /* sem arquivo local */ }
    if (window.DRAGAGEM_PADRAO)
      window.FONTE_DADOS = erro ? `Sem conexão com o servidor: dados antigos, de ${window.DRAGAGEM_PADRAO.meta.modificado}` : "Dados de reserva — nada publicado ainda";
  }
  if (edicao) {
    window.FB = { ...DR, origem: doFirebase ? "firebase" : "local", erro, principal: d?.principal || null };
    await script(XLSX_URL).catch((e) => console.warn(e));       // leitura das planilhas (aba Atualizar dados)
  }

  document.getElementById("app").innerHTML = await corpoP;
  await script(comV("painel/app.js"));
  await script(comV("painel/relatorio.js"));
  if (edicao) await script(comV("painel/importar.js"));
  let faltaRestrito = !doFirebase && verCron;      // abriu sem conexão: a parte restrita é lida quando ela voltar
  vigia.ativar(async (nd) => {               // alguém publicou: todos recebem sem recarregar a página
    if (!nd.principal || !nd.ciclos.length) return;
    if (faltaRestrito) { faltaRestrito = false; nd = await vigia.restrito({ cronograma: true }).catch(() => nd); }
    DR.aplicarNoPainel(nd, verCron);
    if (window.FB) Object.assign(window.FB, { principal: nd.principal, origem: "firebase", erro: null });
    window.aoAtualizarDados?.();
  });
  const conta = await import(comV("./conta.js"));
  conta.montar(ses, { comV });
  ligarAnalytics().catch(() => {});
}

iniciar().catch((e) => {
  console.error(e);
  document.getElementById("app").innerHTML = `<p style="padding:24px;font-family:system-ui">Erro ao abrir o painel: ${String(e.message || e)}</p>`;
});
