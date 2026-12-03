/* Carregador do painel (index.html e secret.html).
   1. injeta o corpo da página (painel/corpo.html);
   2. lê os dados do Firestore (controles/dragagem) — a leitura não baixa cronograma nem aferição;
   3. se o Firebase estiver vazio ou fora do ar, usa os arquivos locais (dados_dragagem.js /
      cronograma_dragagem.js), avisando no topo;
   4. carrega painel/app.js e, na edição, painel/importar.js. */
import { ligarAnalytics } from "../firebase/firebase-init.js";
import * as DR from "../firebase/dragagem.js";

const EDICAO = document.body.dataset.modo === "edicao";
const V = new URL(import.meta.url).searchParams.get("v");            // versão (ver importmap no HTML)
const comV = (u) => (V ? `${u}?v=${V}` : u);
const script = (src) => new Promise((ok, erro) => {
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = () => erro(new Error("não foi possível carregar " + src));
  document.body.appendChild(s);
});

async function iniciar() {
  // o esqueleto (painel/esqueleto.js) fica na tela até os dados chegarem; o corpo real só entra
  // imediatamente antes do app.js desenhar, para não aparecerem blocos vazios
  const corpoP = fetch(comV("painel/corpo.html"),{ cache: "no-cache" }).then((r) => r.text());
  let d = null, erro = null;
  try { d = await DR.lerDragagem({ completo: EDICAO }); }
  catch (e) { erro = e; console.warn("Firebase:", e); }

  const doFirebase = d && d.ciclos.length > 0;
  if (doFirebase) DR.aplicarNoPainel(d, EDICAO);
  else {
    try { await script("dados_dragagem.js"); } catch (e) { /* sem arquivo local */ }
    try { await script("cronograma_dragagem.js"); } catch (e) { /* idem */ }
    if (window.CRONOGRAMA) window.RESUMO_DRAGAGEM = DR.resumoDoCronograma(window.CRONOGRAMA, true);
    if (!EDICAO) window.CRONOGRAMA = undefined;          // a leitura só precisa do resumo
    if (window.DRAGAGEM_PADRAO)
      window.FONTE_DADOS = `Arquivos locais — ${erro ? "Firebase indisponível" : "nada publicado no Firebase ainda"}`
        + ` · gerado em ${window.DRAGAGEM_PADRAO.meta?.modificado || "?"}`;
  }
  // a página de edição recebe as funções de publicação
  if (EDICAO) window.FB = { ...DR, origem: doFirebase ? "firebase" : "local", erro, principal: d?.principal || null };

  document.getElementById("app").innerHTML = await corpoP;
  await script(comV("painel/app.js"));
  if (EDICAO) await script(comV("painel/importar.js"));
  ligarAnalytics().catch(() => {});
}

iniciar().catch((e) => {
  console.error(e);
  document.getElementById("app").innerHTML = `<p style="padding:24px;font-family:system-ui">Erro ao abrir o painel: ${String(e.message || e)}</p>`;
});
