"use strict";
/* Modo da página, definido pelo login em painel/iniciar.js: "leitura" (só o Painel), "cronograma"
   (Painel + Cronograma) ou "edicao" (tudo; admin também vê Acessos). Elementos com data-so="cron",
   "edicao" ou "admin" somem para quem não tem o acesso. Isto é só a interface: os dados restritos
   já nem chegam ao navegador sem permissão (regras do Firestore). */
const MODO = document.body.dataset.modo || "leitura";
const EDICAO = MODO === "edicao", VER_CRON = EDICAO || MODO === "cronograma", ADMIN = EDICAO && document.body.dataset.admin === "1";
const PODE = {edicao: EDICAO, cron: VER_CRON, admin: ADMIN};
document.querySelectorAll("[data-so]").forEach(e => { if (!PODE[e.dataset.so]) e.remove(); });
/* ============ Constantes ============ */
// Volume previsto = soma das atividades de dragagem do cronograma (volumes corrigidos na aba Atualizar dados);
// sem conexão, vale o total do cronograma publicado em 28/12/2026 (trocar aqui se o previsto mudar)
const volumeProjeto = () => (window.CRONOGRAMA?.atividades || []).filter(a => a.tipo === "dragagem").reduce((s, a) => s + (a.vol || 0), 0)
  || window.RESUMO_DRAGAGEM?.volume_previsto || 265000;
const fontePrevisto = () => window.CRONOGRAMA || window.RESUMO_DRAGAGEM?.volume_previsto ? "cronograma" : "último cronograma conhecido";
let VOLUME_PROJETO = volumeProjeto(), FONTE_PREVISTO = fontePrevisto();      // refeitos quando chegam dados novos
const FASES = [
  {k:"carga",   n:"Carregamento",        c:"--p-carga"},
  {k:"espera",  n:"Espera",              c:"--p-espera"},
  {k:"viagem",  n:"Viagem e despejo",    c:"--p-viagem"},
  {k:"retorno", n:"Retorno",             c:"--p-retorno"},
];
const COR_BAT = {TS12:"--s-ts12", TS13:"--s-ts13"};
const COR_BACIA = {NORTE:"--s-norte", SUL:"--s-sul"};
const $ = s => document.querySelector(s);
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const LS = {get(k){try{return localStorage.getItem(k)}catch(e){return null}}, set(k,v){try{localStorage.setItem(k,v)}catch(e){}}, del(k){try{localStorage.removeItem(k)}catch(e){}}};

/* ============ Datas (tudo em número serial do Excel, em dias) ============ */
const s2d = s => new Date(Math.round((s - 25569) * 864e5));
const d2s = (y,m,d) => Date.UTC(y,m-1,d)/864e5 + 25569;
const pad = n => String(n).padStart(2,"0");
const fData = s => { const d = s2d(s); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`; };
const fDataC = s => { const d = s2d(s); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth()+1)}`; };
const fHora = s => { const m = Math.round((s % 1) * 1440) % 1440; return `${pad(Math.floor(m/60))}:${pad(m%60)}`; };
const fDH = s => s == null ? "—" : `${fDataC(s)} ${fHora(s)}`;
const fIso = s => { const d = s2d(s); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`; };
const iso2s = v => { const [y,m,d] = v.split("-").map(Number); return d2s(y,m,d); };
const MESES = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
const fN = (n,d=0) => n == null || isNaN(n) ? "—" : n.toLocaleString("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d});
const fHr = h => { if (h == null || isNaN(h)) return "—"; const m = Math.round(h*60); return `${Math.floor(m/60)}h${pad(m%60)}`; };

function lerData(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") return Math.floor(v);
  if (v instanceof Date) return d2s(v.getFullYear(), v.getMonth()+1, v.getDate());
  const m = String(v).match(/(\d{1,2})\/+(\d{1,2})\/+(\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return d2s(y, +m[2], +m[1]); }
  return null;
}
function lerHora(v, avisos, rot){
  if (v == null || v === "") return null;
  if (typeof v === "number") {
    if (v > 20000) return v % 1;     // célula com data + hora completas: vale o horário
    if (v >= 1) avisos.push(`${rot}: hora acima de 24h (${fN(v*24,1)}h) — considerado só o horário`); return v % 1; }
  if (v instanceof Date) return (v.getHours()*60 + v.getMinutes())/1440;
  const m = String(v).match(/(\d{1,2}):(\d{2})/);
  return m ? (+m[1]*60 + +m[2])/1440 : null;
}

/* ============ Quadrantes ============ */
function lerQuadrantes(txt){
  const out = new Set(), erros = [];
  if (txt == null) return {lista:[], erros};
  const norm = t => { t = t.trim().toUpperCase().replace(/\s+/g,"");
    // malhas de letra + número (N, B, T, A — plano RA2-B): "N17" é a célula N17, não 17N; "B5" (-10 Norte) não é 5B
    if (/^[ABNT]\d{1,2}$/.test(t) && window.MAPA_BASE?.malha?.[t]) return {r:"", c:t};
    let m = t.match(/^(\d{1,2})([A-Z])$/);
    // "29N" que não existe na malha Norte = N29 da malha nova (o RDO 066 escreve assim)
    if (m && m[2] === "N" && !window.MAPA_BASE?.malha?.[t] && window.MAPA_BASE?.malha?.["N" + +m[1]]) return {r:"", c:"N" + +m[1]};
    if (m) return {r:+m[1], c:m[2]};
    m = t.match(/^([A-Z])(\d{1,2})$/); if (m) return {r:+m[2], c:m[1]};
    return null; };
  // "/", "-", "–", ";" e "," separam quadrantes (a produção usa "7E - 8E - 8F" como lista)
  for (const parte of String(txt).split(/[\/;,\-–]/)) {
    if (!parte.trim()) continue;
    const q = norm(parte);
    // nome que saiu na R03 (17A-17G, 16H, 15I, 14J, 13L, 12M, 11M) = mesma célula com o nome novo (N45-N58)
    if (q) { const k = q.r + q.c, ap = window.MAPA_BASE?.apelidos?.[k]; out.add(ap && !window.MAPA_BASE.malha[k] ? ap : k); }
    else erros.push(parte.trim());
  }
  return {lista:[...out], erros};
}

/* ============ Leitura da planilha ============ */
/* Bacia vem dos QUADRANTES, não do texto digitado: malha Sul (cota -14, até 4A/5A/6A) e platô -5 (cota -08) = Sul;
   malha Norte (cota -15, de 9X/10X em diante) = Norte — confere com os platôs do projeto executivo DRA-DWG-00001-A.
   pesoB = fração do ciclo em cada bacia (quadrantes rateados igualmente, como no mapa). Sem quadrante reconhecido,
   vale a bacia digitada. */
const baciaQ = q => { const b = window.MAPA_BASE?.malha?.[q]?.bloco; return !b ? null : b.startsWith("norte") ? "NORTE" : "SUL"; };
function pesoBacias(quads, declarada){
  const p = {}; let n = 0;
  quads.forEach(q => { const b = baciaQ(q); if (b) { p[b] = (p[b] || 0) + 1; n++; } });
  if (n) { for (const k in p) p[k] /= n; return p; }
  const ds = declarada.split(/\s*\/\s*/).filter(Boolean); ds.forEach(b => p[b] = 1 / ds.length); return p;
}
const VOL_CARGA = 1000;                            // m³ por carga quando ainda não há nenhuma lançada
function interpretar(linhas){
  const cfg = {batimetria:null, acumulado:null, fator:null};
  for (const l of linhas.slice(0,8)) for (let i=0;i<l.length-1;i++) {
    const t = typeof l[i] === "string" ? l[i].toLowerCase() : "";
    if (t.includes("batimetria")) cfg.batimetria = +l[i+1]; cfg.batRot = cfg.batRot || (t.includes("batimetria") ? l[i].replace(/:$/,"") : null);
    if (t.startsWith("acumulado")) cfg.acumulado = +l[i+1], cfg.acuRot = l[i].replace(/:$/,"");
    if (t.includes("fator")) cfg.fator = +l[i+1];
  }
  if (!cfg.fator && cfg.batimetria && cfg.acumulado) cfg.fator = cfg.batimetria / cfg.acumulado;
  let h = linhas.findIndex(l => l && l.some(c => typeof c === "string" && c.trim().toUpperCase() === "BACIA"));
  const base = h >= 0 ? linhas[h].findIndex(c => typeof c === "string" && c.trim().toUpperCase() === "BACIA") : 1;
  const ciclos = [];
  let volAnt = VOL_CARGA;                          // última carga lançada: estimativa das que ainda não têm volume
  for (let i = Math.max(h+1,0); i < linhas.length; i++) {
    const l = linhas[i] || [], c = k => l[base + k];
    const num = c(4);
    // sem bacia só vale se tiver início de carga (ciclo recém-lançado sem quadrante; a bacia vem dos quadrantes)
    if (typeof num !== "number" || (c(0) != null && typeof c(0) !== "string") || /CICLOS/i.test(c(0) || "") || (!c(0) && lerData(c(5)) == null)) continue;
    const av = [], rot = "";
    const dIni = lerData(c(5)), hIni = lerHora(c(6), av, "Hora início carga");
    const dFim = lerData(c(7)), hFim = lerHora(c(8), av, "Hora fim carga");
    const dSai = lerData(c(10)), hSai = lerHora(c(11), av, "Hora saída");
    const desDH = typeof c(12) === "number" && c(12) > 20000 ? c(12) : null;     // do Firebase: data e hora juntas
    const hDes = desDH == null ? lerHora(c(12), av, "Hora despejo") : null;
    const dRet = lerData(c(13)), hRet = lerHora(c(14), av, "Hora retorno");
    if (typeof c(13) === "string") av.push(`Data de retorno digitada como texto ("${c(13)}")`);
    const t = {
      ini: dIni != null && hIni != null ? dIni + hIni : null,
      fim: dFim != null && hFim != null ? dFim + hFim : null,
      sai: dSai != null && hSai != null ? dSai + hSai : null,
      ret: dRet != null && hRet != null ? dRet + hRet : null,
    };
    t.des = desDH ?? (t.sai != null && hDes != null ? Math.floor(t.sai) + hDes + (hDes < (t.sai % 1) ? 1 : 0) : null);
    const dur = (a,b,n) => { if (a == null || b == null) return null; const h = (b-a)*24;
      if (h < 0 || h > 72) { av.push(`${n}: ${fN(h,1)}h — fora do esperado, desconsiderado`); return null; } return h; };
    const q = lerQuadrantes(c(1));
    if (q.erros.length) av.push(`Quadrante não identificado: ${q.erros.join(", ")}`);
    let vol = typeof c(17) === "number" ? c(17) : null, volAj = typeof c(18) === "number" ? c(18) : null, estimado = false;
    if (vol == null && t.fim != null) { vol = volAnt; volAj = cfg.fator ? vol*cfg.fator : null; estimado = true;
      if (t.ret != null) av.push(`Ciclo completo sem volume lançado — estimado em ${fN(vol)} m³`); }
    else if (vol != null) volAnt = vol;
    if (vol != null && volAj == null && cfg.fator) volAj = vol * cfg.fator;
    const bacia = String(c(0) ?? "").trim().toUpperCase(), pesoB = pesoBacias(q.lista, bacia);
    const bacias = ["NORTE", "SUL"].filter(b => pesoB[b]).concat(Object.keys(pesoB).filter(b => b !== "NORTE" && b !== "SUL"));
    ciclos.push({
      n:num, linha:i+1, bacia, bacias, pesoB, baciaTxt: bacias.join(" / "),
      quadTxt: c(1) == null ? "" : String(c(1)), quads:q.lista,
      cota: typeof c(2) === "number" ? c(2) : null,
      bat: String(c(3)||"").trim().toUpperCase(),
      t, vol, volAj, estimado, avisos:av,
      h: { carga:dur(t.ini,t.fim,"Carregamento"), espera:dur(t.fim,t.sai,"Espera"), viagem:dur(t.sai,t.des,"Viagem"),
           retorno:dur(t.des,t.ret,"Retorno"), total:dur(t.ini,t.ret,"Ciclo total") },
      status: t.ret != null ? "Completo" : t.sai != null ? "Em viagem" : t.fim != null ? "Carregado" : "Carregando",
    });
  }
  return {cfg, ciclos};
}

/* ============ Batimetrias: fator de ajuste por período ============
   Cada batimetria (data + volume medido) corrige os ciclos iniciados entre a batimetria
   anterior (inclusive) e a véspera dela: fator = volume medido no período ÷ volume nominal do período.
   Ciclos depois da última batimetria usam o fator ACUMULADO (todo o medido ÷ todo o nominal até a
   última batimetria), mais estável que o fator de um período só. O volume pode ser lançado acumulado (desde o
   início da dragagem) ou só do período. */
let BAT = null;                       // lista em uso: [{data (serial), volume, tipo: "acumulado"|"periodo", obs}]
let BAT_VISTAS;                       // o que estava publicado quando BAT foi lida (conferido ao salvar)
let BAT_SALVA = null;                 // cópia do que está publicado, para saber se há alterações
const batJson = l => JSON.stringify((l||[]).map(b => [b.data, b.volume, b.tipo, b.obs || ""]));
function batimetriasIniciais(D){
  if (Array.isArray(window.BATIMETRIAS)) return window.BATIMETRIAS.map(b => ({...b}));
  // legado (antes do cadastro): um resultado + nominal acumulado; data = dia em que o nominal atingiu o acumulado
  const cfg = D.cfg; if (!cfg.batimetria || !cfg.acumulado) return [];
  const cs = D.ciclos.filter(c => c.vol != null && c.t.fim != null).sort((a,b) => a.t.fim - b.t.fim);
  let s = 0; const c = cs.find(c => (s += c.vol) >= cfg.acumulado - 1e-6);
  return c ? [{data: Math.floor(c.t.fim), volume: cfg.batimetria, tipo: "acumulado", obs: "", legado: true}] : [];
}
function calcularPeriodos(ciclos, bats){
  const lista = bats.filter(b => b.data != null && b.volume > 0).sort((a,b) => a.data - b.data);
  const per = []; let acuAnt = 0, dAnt = -Infinity, totMed = 0, totNom = 0;
  for (const b of lista){
    const acu = b.tipo === "periodo" ? acuAnt + b.volume : b.volume, medido = acu - acuAnt;
    const cs = ciclos.filter(c => c.vol != null && (c.t.ini ?? c.t.fim) >= dAnt && (c.t.ini ?? c.t.fim) < b.data);
    const nom = cs.reduce((s,c) => s + c.vol, 0);
    const fator = nom > 0 && medido > 0 ? medido / nom : null;
    per.push({b, de: dAnt, ate: b.data, medido, acu, nom, n: cs.length, fator});
    acuAnt = acu; dAnt = b.data; if (fator) { totMed += medido; totNom += nom; }
  }
  const depois = ciclos.filter(c => c.vol != null && (c.t.ini ?? c.t.fim) >= dAnt);
  return {per, fAcu: totNom > 0 ? totMed / totNom : null, desde: per.length ? dAnt : null, nDepois: depois.length, nomDepois: depois.reduce((s,c) => s + c.vol, 0)};
}
function aplicarBatimetrias(){
  const D = S.dados;
  if (!BAT) { BAT_VISTAS = window.BATIMETRIAS_VISTAS; BAT = batimetriasIniciais(D); BAT_SALVA = Array.isArray(window.BATIMETRIAS) ? batJson(BAT) : null; }
  const P = D.bat = calcularPeriodos(D.ciclos, BAT);
  for (const c of D.ciclos){
    if (c.volAj0 === undefined) c.volAj0 = c.volAj;
    if (c.vol == null) { c.fator = null; continue; }
    if (!P.per.length) { c.volAj = c.volAj0; c.fator = c.vol && c.volAj0 != null ? c.volAj0 / c.vol : null; continue; }
    const r = c.t.ini ?? c.t.fim, p = P.per.find(p => r >= p.de && r < p.ate);
    c.per = p || null;                                    // null = depois da última batimetria (estimado)
    c.fator = p?.fator ?? P.fAcu;
    c.volAj = c.fator ? c.vol * c.fator : null;
  }
}

/* ============ Estado ============ */
const S = {dados:null, fonte:"", de:null, ate:null, grupo:"dia", bacia:"", bat:"", cota:"", vol:"aj", ref:"ini",
  mMet:"vol", mEsc:"per", sel:null, replay:null, sort:{k:"n", d:1}};
const charts = {};

function carregarLinhas(linhas, fonte, meta){
  S.dados = interpretar(linhas);
  aplicarBatimetrias();
  S.meta = meta || null;
  S.dados.ciclos.forEach(c => { c.orig = meta?.ciclos?.[c.n] || null; c.cotas = c.orig?.cotas ? lerCotas(c.orig.cotas) : null; });
  S.fonte = fonte;
  const cs = S.dados.ciclos, datas = cs.map(c => c.t.ini).filter(x => x != null);
  S.min = Math.floor(Math.min(...datas)); S.max = Math.floor(Math.max(...cs.map(c => c.t.ret ?? c.t.sai ?? c.t.fim ?? c.t.ini).filter(x=>x!=null)));
  S.de = S.min; S.ate = S.max;
  const opts = (sel, vals, fmt=v=>v) => { const el = $(sel), atual = el.value; el.length = 1; vals.forEach(v => el.add(new Option(fmt(v), v))); el.value = vals.map(String).includes(atual) ? atual : ""; };
  opts("#fBacia", [...new Set(cs.flatMap(c => c.bacias))].sort());
  opts("#fBatelao", [...new Set(cs.map(c => c.bat))].sort());
  opts("#fCota", [...new Set(cs.flatMap(cotasDe))].sort((a,b)=>b-a), v => `${v} m`);
  const q = /^Última atualização: (\d\d\/\d\d)\/\d{4} às ([\d:]+)/.exec(fonte);          // no celular só cabe a data (css/celular.css)
  $("#fonte").innerHTML = q ? `<span class="h-larga">${esc(fonte)}</span><span class="h-curta">Atualizado ${q[1]} ${q[2]}</span>` : esc(fonte);
  render();
}

/* ============ Filtros ============ */
const refData = c => S.ref === "fim" ? (c.t.fim ?? c.t.ini) : S.ref === "desc" ? (c.t.des ?? c.t.fim ?? c.t.ini) : c.t.ini;
const passaDim = c => (!S.bacia || c.bacias.includes(S.bacia)) && (!S.bat || c.bat === S.bat) && (!S.cota || fracCota(c, +S.cota) > 0);
const noPeriodo = c => { const r = refData(c); return r != null && r >= S.de && r < S.ate + 1; };
const volDe = c => S.vol === "aj" ? (c.volAj ?? 0) : (c.vol ?? 0);
// ciclo em platôs de cotas diferentes: c.cotas = {quadrante: cota} e c.cota = a mais funda; nos outros vale c.cota
function cotaQ(c, q){ return c.cotas?.[q] ?? c.cota; }
function cotasDe(c){ return [...new Set(c.cotas ? c.quads.map(q => cotaQ(c, q)) : [c.cota])].filter(v => v != null); }
/** parte do ciclo na cota k (e na bacia filtrada), pelos quadrantes */
function fracCota(c, k){
  if (!c.cotas) return c.cota === k ? (S.bacia ? c.pesoB[S.bacia] || 0 : 1) : 0;
  return c.quads.filter(q => cotaQ(c, q) === k && (!S.bacia || baciaQ(q) === S.bacia)).length / c.quads.length;
}
// parte do ciclo que cai na bacia e na cota filtradas (pelos quadrantes); sem filtro, o ciclo todo
const fracB = c => S.cota ? fracCota(c, +S.cota) : S.bacia ? (c.pesoB[S.bacia] || 0) : 1, volF = c => volDe(c) * fracB(c);
const filtrados = () => S.dados.ciclos.filter(c => passaDim(c) && noPeriodo(c));

function chave(s){
  const d = Math.floor(s);
  if (S.grupo === "dia") return d;
  if (S.grupo === "semana") return d - ((d - 2) % 7 + 7) % 7;      // segunda-feira
  const x = s2d(d); return d2s(x.getUTCFullYear(), x.getUTCMonth()+1, 1);
}
function rotulo(k){
  if (S.grupo === "dia") return fDataC(k);
  if (S.grupo === "semana") return "sem " + fDataC(k);
  const x = s2d(k); return `${MESES[x.getUTCMonth()]}/${String(x.getUTCFullYear()).slice(2)}`;
}
function baldes(){
  const ks = []; let k = chave(S.de);
  while (k <= S.ate) { ks.push(k); k = chave(S.grupo === "mes" ? (()=>{const x=s2d(k);return d2s(x.getUTCFullYear(), x.getUTCMonth()+2, 1);})() : k + (S.grupo === "dia" ? 1 : 7)); }
  return ks;
}
/* Janela de produção: de max(início do período, 1º ciclo da obra com os filtros de bacia/batelão/cota)
   até min(fim do período, último dado). Dias antes do início real da dragagem não entram na média. */
function janelaProd(){
  // só ciclos com volume apontado: do 1º ao último dia com volume (respeitando o período e os filtros)
  const ds = S.dados.ciclos.filter(c => passaDim(c) && c.vol != null).map(refData).filter(v => v != null).map(Math.floor);
  const ini0 = ds.length ? Math.min(...ds) : S.min, fim0 = ds.length ? Math.max(...ds) : S.max;
  const ini = Math.max(S.de, ini0), fim = Math.max(ini, Math.min(S.ate, fim0));
  return {ini, fim, dias: fim - ini + 1, ini0};
}
const diasNoBalde = k => { const ini = Math.max(k, S.de, S.janela?.ini ?? S.de); let fim;
  if (S.grupo === "dia") fim = k; else if (S.grupo === "semana") fim = k + 6; else { const x = s2d(k); fim = d2s(x.getUTCFullYear(), x.getUTCMonth()+2, 1) - 1; }
  fim = Math.min(fim, S.ate, S.janela?.fim ?? S.max); return Math.max(1, fim - ini + 1); };

/* ============ Render geral ============ */
function render(){
  if (!S.dados) return;
  $("#fDe").value = fIso(S.de); $("#fAte").value = fIso(S.ate);
  $("#fAviso").textContent = S.avisoPer || ""; S.avisoPer = "";
  // resumo do botão Filtros (celular): período, agrupamento e quantos filtros estão ativos
  const nAtivos = [S.bacia, S.bat, S.cota].filter(Boolean).length + (S.vol === "nom") + (S.ref !== "ini");
  $("#filtrosResumo").textContent = `${fDataC(S.de)} a ${fDataC(S.ate)} · por ${S.grupo === "mes" ? "mês" : S.grupo}${nAtivos ? ` · ${nAtivos} filtro${nAtivos > 1 ? "s" : ""}` : ""}`;
  const cs = filtrados();
  S.janela = janelaProd();
  // só a aba aberta é desenhada; as outras, quando a pessoa entra nelas (abrirTela chama render)
  const aberta = sel => { const el = $(sel); return el && !el.hidden; };
  if (aberta("#telaPainel")) { renderKpis(cs); renderCharts(cs); prepararReplay(); renderMapa(); renderDetalhe(); renderGantt(cs); }
  if (VER_CRON && aberta("#telaCron")) { renderCronograma(); renderFases(); }
  if (EDICAO) { renderAlertas(); if (aberta("#telaDados")) { renderBatimetrias(); renderTabela(cs); } }
}

function renderAlertas(){
  const cs = S.dados.ciclos.filter(c => c.avisos.length);
  $("#alertas").innerHTML = cs.length ? `<details class="alertas"><summary>⚠ ${cs.length} ${cs.length === 1 ? "ciclo" : "ciclos"} com dados a conferir</summary>
    <ul style="margin:6px 0 0;padding-left:18px">${cs.map(c => `<li>Ciclo ${c.n}: ${esc(c.avisos.join("; "))}</li>`).join("")}</ul></details>` : "";
}

function media(a){ a = a.filter(v => v != null && !isNaN(v)); return a.length ? a.reduce((x,y)=>x+y,0)/a.length : null; }

/* período da dragagem na baseline (cronograma completo na edição; resumo do Firebase na leitura) */
function periodoBaseline(){
  const atv = ATV_BL(), R = window.RESUMO_DRAGAGEM || {};
  const ini = atv.length ? Math.min(...atv.map(a => a.bl_ini)) : R.baseline_ini, fim = atv.length ? Math.max(...atv.map(a => a.bl_fim)) : R.baseline_fim;
  return ini == null || fim == null ? null : { ini, fim, dias: fim - ini + 1 };
}
/* produtividade prevista: volume previsto ÷ duração da dragagem na baseline (operação 24 h, independe dos filtros) */
function prodPrevista(B){
  if (!B) return ["Produtividade prevista", "—", "sem cronograma"];
  return ["Produtividade prevista", fN(VOLUME_PROJETO / B.dias) + " m³/dia", `baseline: ${B.dias} dias`, null,
    `${fN(VOLUME_PROJETO)} m³ do cronograma ÷ ${B.dias} dias da baseline (${fData(B.ini)} a ${fData(B.fim)}), operação 24 h.`];
}
/* nota abaixo dos cards: quais batimetrias corrigem os volumes exibidos (conforme o filtro de datas) */
function renderNotaBat(cs, corte){
  const el = $("#notaBat"); if (!el) return;
  if (S.vol !== "aj") { el.innerHTML = `Volumes <b>nominais</b>, sem correção pela batimetria.`; return; }
  const P = S.dados.bat;
  if (!P || !P.per.length) { el.innerHTML = `Nenhuma batimetria cadastrada: volumes sem correção.`; return; }
  // ciclos do período filtrado + acumulado até a data de corte (card de avanço)
  const usados = S.dados.ciclos.filter(c => c.vol != null && refData(c) < corte + 1);
  const pers = [...new Set(usados.map(c => c.per).filter(Boolean))].sort((a,b) => a.ate - b.ate);
  const nome = p => `<b>${p.b.obs ? esc(p.b.obs) + " · " : ""}${fData(p.ate)}</b> (${fN(p.fator * 100, 1)}%)`;
  const est = cs.filter(c => c.vol != null && !c.per).length || usados.filter(c => !c.per).length;
  el.innerHTML = `<span class="ico">✓</span> Volumes ajustados pel${pers.length > 1 ? "as batimetrias" : "a batimetria"} ${pers.length > 1 ? pers.slice(0, -1).map(nome).join(", ") + " e " + nome(pers.at(-1)) : pers.map(nome).join("")}`
    + (est ? `. <span class="est">${est} ${est === 1 ? "ciclo" : "ciclos"} depois de ${fData(P.desde)} ainda sem batimetria: fator acumulado de ${fN(P.fAcu * 100, 1)}% (estimativa).</span>` : ".");
}
function renderKpis(cs){
  const comVol = cs.filter(c => c.vol != null);       // médias só com ciclos que já têm volume apontado
  const vol = comVol.reduce((s,c)=>s+volF(c),0);
  const volNom = comVol.reduce((s,c)=>s+c.vol*fracB(c),0);
  const J = S.janela, dias = J.dias;
  const completos = cs.filter(c => c.status === "Completo").length;
  // m³/h: volume real das cargas ÷ horas delas (a carga já foi de 1.200 e hoje é de 1.000 m³)
  const comHora = comVol.filter(c => c.h.carga > 0), m3h = comHora.reduce((s,c)=>s+volDe(c),0) / comHora.reduce((s,c)=>s+c.h.carga,0);
  const tCarga = media(comVol.map(c=>c.h.carga)), tTot = media(comVol.map(c=>c.h.total));
  const todos = S.dados.ciclos.filter(c => c.vol != null && refData(c) < S.ate + 1);
  const acuAj = todos.reduce((s,c)=>s+(c.volAj ?? 0),0), acuNom = todos.reduce((s,c)=>s+c.vol,0);
  const aj = S.vol === "aj", acu = aj ? acuAj : acuNom;
  const pct = acu / VOLUME_PROJETO;
  const ritmo = comVol.length ? vol / dias : 0;
  const resta = Math.max(0, VOLUME_PROJETO - acu);
  const prev = ritmo > 0 && !S.bacia && !S.bat && !S.cota ? J.fim + resta / ritmo : null;
  const corte = Math.min(S.ate, S.max);

  // avanço previsto na data de corte: baseline do cronograma (curva em S por atividade, como o P6)
  const B = periodoBaseline();
  const pctPrev = blFrac(corte);
  const dPP = pctPrev != null ? (pct - pctPrev) * 100 : null;

  // ciclos restantes: volume que falta ÷ volume médio por ciclo (ajustado ou nominal)
  const porCiclo = todos.length ? acu / todos.length : 0;
  const cicRest = porCiclo > 0 ? Math.ceil(resta / porCiclo) : null;

  const k = [
    ["Volume no período", fN(vol) + " m³", aj ? `nominal ${fN(volNom)} m³` : `${comVol.length} cargas`, null,
      aj ? `Volume nominal × fator da batimetria do período de cada ciclo (média ${fN(volNom ? vol / volNom * 100 : 0,1)}%).` : "Soma dos volumes lançados, sem correção."],
    ["Ciclos", fN(cs.length), `${completos} completos · ${cs.length - completos} em andamento`],
    ["Produtividade", fN(ritmo) + " m³/dia", `${dias} dias · ${fN(comVol.length / dias,2)} ciclos/dia`, null,
      `Ciclos com volume apontado, de ${fData(J.ini)} a ${fData(J.fim)} (dias corridos; dias antes do 1º ciclo não contam).`],
    prodPrevista(B),
    ["Ciclos restantes", cicRest != null ? "~" + fN(cicRest) : "—", porCiclo ? `${fN(porCiclo)} m³ por ciclo (${aj ? "ajustado" : "nominal"})` : "sem ciclos com volume", null,
      porCiclo ? `${fN(resta)} m³ restantes ÷ ${fN(porCiclo)} m³ (média ${aj ? "ajustada" : "nominal"} de ${todos.length} ciclos até ${fData(corte)}).` : null],
    ["Previsão de término", prev ? fData(prev) : "—",
      (B ? `baseline: <b>${fData(B.fim)}</b>` + (prev ? ` · ${Math.round(prev - B.fim) > 0 ? `+${fN(Math.round(prev - B.fim))} dias` : Math.round(prev - B.fim) < 0 ? `${fN(Math.round(B.fim - prev))} dias antes` : "no prazo"}` : "") + " · "
        : "") + (prev ? "no ritmo do período" : (ritmo > 0 ? "sem filtros de bacia/batelão/cota" : "sem produção no período")), null,
      `Término projetado: volume que falta ÷ produtividade do período${B ? `. Término da dragagem na baseline: ${fData(B.fim)}.` : "."}`],
    ["Carregamento médio", fHr(tCarga), m3h ? `${fN(m3h)} m³/h` : "—"],
    ["Ciclo completo médio", fHr(tTot), "carga ao retorno"],
  ];
  const tag = dPP == null ? "" : `<span class="dtag ${dPP >= 0 ? "pos" : "neg"}">${dPP >= 0 ? "+" : "−"}${fN(Math.abs(dPP),2)}% ${dPP >= 0 ? "à frente" : "atrás"}</span>`;
  const hero = `<div class="kpi hero" title="${esc(`Volume ${aj ? "ajustado" : "nominal"} acumulado até ${fData(corte)} sobre o previsto no ${FONTE_PREVISTO}.`
      + (B ? ` Previsto: baseline do cronograma (${fData(B.ini)} a ${fData(B.fim)}), cada atividade em curva em S como no P6.` : ""))}">
    <div class="t">Avanço do projeto</div>
    <div class="v">${fN(pct*100,2)}%<small>real</small></div>
    <div class="s">${fN(acu)} de ${fN(VOLUME_PROJETO)} m³ · faltam ${fN(resta)} m³</div>
    <div class="heroDelta">${pctPrev != null ? `<span>Previsto em ${fData(corte)}: <b>${fN(pctPrev*100,2)}%</b></span>${tag}` : `<span>sem cronograma para comparar</span>`}</div>
    <div class="heroRef"><span><i class="lg"></i>real ${aj ? "(ajustado)" : "(nominal)"}</span>${pctPrev != null ? `<span><i class="mk"></i>previsto na baseline</span>` : ""}</div>
    <div class="bar"><i style="width:${Math.min(100,pct*100)}%"></i>${pctPrev != null ? `<span class="prev" style="left:${pctPrev*100}%"></span>` : ""}</div>
  </div>`;
  renderNotaBat(cs, corte);
  $("#kpis").innerHTML = hero + k.map(([t,v,s,p,dica]) => `<div class="kpi"${dica ? ` title="${esc(dica)}"` : ""}><div class="t">${t}</div><div class="v">${v}</div><div class="s">${s}</div>${p!=null?`<div class="bar"><i style="width:${Math.min(100,p*100)}%"></i></div>`:""}</div>`).join("");
}

/* ============ Gráficos ============ */
function base(extra={}){
  const ink = css("--muted"), grid = css("--grid");
  return Object.assign({
    responsive:true, maintainAspectRatio:false, animation:false,
    interaction:{mode:"index", intersect:false},
    plugins:{legend:{display:false}, tooltip:{callbacks:{}}},
    scales:{
      x:{grid:{display:false}, ticks:{color:ink, maxRotation:0, autoSkip:true}, border:{color:grid}},
      y:{grid:{color:grid}, ticks:{color:ink, callback:v=>fN(v)}, border:{display:false}, beginAtZero:true},
    },
  }, extra);
}
function desenhar(id, cfg){
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), cfg);
}
const barra = (label, data, cor, stack) => ({label, data, backgroundColor:css(cor), borderRadius:{topLeft:4,topRight:4}, borderSkipped:"bottom", borderWidth:{top:2}, borderColor:css("--card"), stack, maxBarThickness:42});

function renderCharts(cs){
  Chart.defaults.font.family = '"Segoe UI",system-ui,sans-serif';
  Chart.defaults.color = css("--muted");
  Chart.defaults.plugins.legend.display = false;   // legendas em HTML acima de cada gráfico
  const ks = baldes(), lbl = ks.map(rotulo), idx = new Map(ks.map((k,i)=>[k,i]));
  const z = () => ks.map(()=>0);
  const unid = S.vol === "aj" ? "m³ ajustados" : "m³ nominais";

  // volume por batelão
  const bats = [...new Set(S.dados.ciclos.map(c=>c.bat))].sort();
  const vb = Object.fromEntries(bats.map(b=>[b,z()]));
  cs.forEach(c => { const i = idx.get(chave(refData(c))); if (i!=null && c.vol!=null) vb[c.bat][i] += volF(c); });
  $("#subVol").textContent = `${unid} por batelão`;
  desenhar("cVol", {type:"bar", data:{labels:lbl, datasets:bats.map(b=>barra(b, vb[b], COR_BAT[b]||"--s-ts12", "v"))},
    options:base({plugins:{legend:{display:false}, tooltip:{callbacks:{label:x=>`${x.dataset.label}: ${fN(x.raw)} m³`, footer:t=>`Total: ${fN(t.reduce((s,x)=>s+x.raw,0))} m³`}}}, scales:{...base().scales, x:{...base().scales.x, stacked:true}, y:{...base().scales.y, stacked:true}}})});

  // acumulado × previsto, no agrupamento do cabeçalho (dia/semana/mês): cada ponto = acumulado no fim do dia/semana/mês.
  // Previsto pela baseline e tendência real (o que falta, no ritmo de produtividade do período — o mesmo do card
  // "Previsão de término"). Com filtro de bacia, só a baseline das atividades daquela bacia (volume e datas do
  // cronograma), sem tendência; o ciclo conta pela fração dos seus quadrantes na bacia. Filtro de batelão ou cota: só o real.
  const volB = volF;
  const todos = S.dados.ciclos.filter(c => passaDim(c) && c.vol != null && refData(c) != null).sort((a,b)=>refData(a)-refData(b));
  const atvBL = ATV_BL().filter(a => !S.bacia || a.bacia === S.bacia);
  const comPrev = !S.bat && !S.cota && (!S.bacia || atvBL.length > 0);
  const Bg = periodoBaseline();
  const B = !comPrev ? null : atvBL.length ? {ini: Math.min(...atvBL.map(a=>a.bl_ini)), fim: Math.max(...atvBL.map(a=>a.bl_fim))} : Bg;
  const alvo = S.bacia ? atvBL.reduce((s,a)=>s+a.vol,0) : VOLUME_PROJETO;
  const blAte = d => atvBL.length ? atvBL.reduce((s,a) => s + a.vol * fracBL(a, d+1), 0)       // por atividade: curva diária do P6 (ou sino)
    : alvo * (blFrac(d) ?? 0);                                                                                   // público: curva do resumo
  let soma = 0, j = 0; const acuAte = d => { while (j < todos.length && refData(todos[j]) < d+1) soma += volB(todos[j++]); return soma; };
  // tendência parte do último dia com produção do período (mesma conta do card "Previsão de término")
  const dA = Math.min(S.janela.fim, S.max), vA = todos.filter(c => refData(c) < dA + 1).reduce((s,c)=>s+volB(c),0);
  const ritmoT = S.janela.dias > 0 ? cs.filter(c=>c.vol!=null).reduce((s,c)=>s+volB(c),0) / S.janela.dias : 0;
  const fimT = comPrev && !S.bacia && ritmoT > 0 ? dA + Math.max(0, alvo - vA) / ritmoT : null;   // por bacia: só a baseline (tendência difícil de aferir)
  const fimBalde = k => S.grupo === "dia" ? k : S.grupo === "semana" ? k + 6 : (()=>{ const x = s2d(k); return d2s(x.getUTCFullYear(), x.getUTCMonth()+2, 1) - 1; })();
  const proxBalde = k => S.grupo === "mes" ? (()=>{ const x = s2d(k); return d2s(x.getUTCFullYear(), x.getUTCMonth()+2, 1); })() : k + (S.grupo === "dia" ? 1 : 7);
  const ini = Math.min(S.min, B ? B.ini : S.min);
  const fim = Math.min(ini + 730, Math.max(S.max, B ? B.fim : S.max, fimT ? Math.ceil(fimT) : S.max));
  const kA = []; for (let k = chave(ini); k <= fim; k = proxBalde(k)) kA.push(k);
  const real = kA.map(k => k > S.max ? null : acuAte(Math.min(fimBalde(k), S.max)));
  const iA = kA.findIndex(k => fimBalde(k) >= dA);
  const noPer = kA.map((k,i) => fimBalde(k) >= S.de && k <= S.ate ? real[i] : null);
  const ds = [
    {label:"Real", data:real, borderColor:css("--s-ts12"), backgroundColor:css("--s-ts12"), borderWidth:2.5, pointRadius:0, tension:0, order:2},
    {label:"Período selecionado", data:noPer, borderColor:css("--s-ts12"), backgroundColor:css("--s-ts12")+"33", fill:"origin", borderWidth:0, pointRadius:0, order:4},
  ];
  // linhas só no intervalo com dados: baseline do dia anterior ao início até o término; tendência até o término dela
  if (B) ds.push({label:"Previsto (baseline)", data:kA.map(k => fimBalde(k) < B.ini - 1 || k > B.fim ? null : blAte(fimBalde(k))), borderColor:css("--muted"), borderDash:[6,4], borderWidth:1.8, pointRadius:0, order:3});
  if (fimT) ds.push({label:"Tendência", data:kA.map((k,i) => i < iA || (i > 0 && fimBalde(kA[i-1]) >= fimT) ? null : i === iA ? vA : Math.min(alvo, vA + ritmoT * (fimBalde(k) - dA))),   // parte do ponto atual
    borderColor:css("--s-ts13"), borderDash:[2,3], borderWidth:2.2, pointRadius:0, order:1});
  const lgA = [`<span><i style="background:var(--s-ts12)"></i>Real</span>`];
  if (B) lgA.push(`<span><i class="tr" style="border-color:var(--muted)"></i>Previsto (baseline) · término ${fData(B.fim)}</span>`);
  if (fimT) lgA.push(`<span><i class="tr pt" style="border-color:var(--s-ts13)"></i>Tendência (${fN(ritmoT)} m³/dia) · término ${fData(fimT)}</span>`);
  $("#lgAcu").innerHTML = lgA.join("");
  const nomeB = S.bacia ? "bacia " + S.bacia[0] + S.bacia.slice(1).toLowerCase() : "";
  $("#subAcu").textContent = `${unid} acumulados desde ${fData(S.min)}, por ${S.grupo === "mes" ? "mês" : S.grupo}` + (
    !comPrev ? (S.bacia && !S.bat && !S.cota ? ` · ${nomeB}: sem datas da baseline publicadas` : " · filtro de batelão/cota: sem previsto e tendência")
    : S.bacia ? ` · ${nomeB}: ${fN(alvo)} m³ previstos pela baseline (atividades do cronograma da bacia; volume real pelos quadrantes de cada ciclo)`
    : ` · total previsto ${fN(VOLUME_PROJETO)} m³ (${FONTE_PREVISTO})`);
  desenhar("cAcu", {type:"line", data:{labels:kA.map(k => S.grupo === "dia" ? fDataC(k) : rotulo(k)), datasets:ds},
    options:base({plugins:{legend:{display:false}, tooltip:{filter:x=>x.dataset.label!=="Período selecionado" && x.raw!=null, callbacks:{label:x=>`${x.dataset.label}: ${fN(x.raw)} m³`}}}})});

  // produtividade m³/dia por balde
  const prod = z(); cs.forEach(c => { const i = idx.get(chave(refData(c))); if (i!=null && c.vol!=null) prod[i] += volF(c); });
  const prodDia = prod.map((v,i)=> v / diasNoBalde(ks[i]));
  const med = cs.length ? cs.reduce((s,c)=>s+(c.vol!=null?volF(c):0),0) / S.janela.dias : 0;
  desenhar("cProd", {type:"bar", data:{labels:lbl, datasets:[
      {...barra("m³/dia", prodDia, "--s-ts12"), order:2},
      {type:"line", label:`Média do período (${fN(med)} m³/dia)`, data:ks.map(()=>med), borderColor:css("--target"), borderDash:[5,4], borderWidth:1, pointRadius:0, order:1}]},
    options:base({plugins:{tooltip:{callbacks:{label:x=>`${x.dataset.label}: ${fN(x.raw)} m³/dia`}}}})});

  // ciclos por bacia
  const cb = {NORTE:z(), SUL:z()};
  cs.forEach(c => { const i = idx.get(chave(refData(c))); if (i==null) return; c.bacias.forEach(b => { if (!S.bacia || b === S.bacia) (cb[b] ||= z())[i] += c.pesoB[b]; }); });
  desenhar("cCic", {type:"bar", data:{labels:lbl, datasets:Object.keys(cb).map(b=>barra(b==="NORTE"?"Norte":b==="SUL"?"Sul":b, cb[b], COR_BACIA[b]||"--s-norte", "c"))},
    options:base({plugins:{tooltip:{callbacks:{label:x=>`${x.dataset.label}: ${fN(x.raw, x.raw%1?1:0)} ciclos`}}}, scales:{...base().scales, x:{...base().scales.x, stacked:true}, y:{...base().scales.y, stacked:true, ticks:{color:css("--muted"), precision:0}}}})});

  // composição do tempo
  const lg = FASES.map(f=>`<span><i style="background:var(${f.c})"></i>${f.n}</span>`).join("");
  $("#lgFases").innerHTML = $("#lgFases2").innerHTML = $("#lgFases3").innerHTML = lg;
  const grupos = ks.map(()=>[]); cs.forEach(c => { const i = idx.get(chave(refData(c))); if (i!=null && c.h.total!=null) grupos[i].push(c); });
  desenhar("cTempo", {type:"bar", data:{labels:lbl, datasets:FASES.map(f=>barra(f.n, grupos.map(g=>media(g.map(c=>c.h[f.k])) ?? 0), f.c, "t"))},
    options:base({plugins:{tooltip:{callbacks:{label:x=>`${x.dataset.label}: ${fHr(x.raw)}`, footer:t=>`Ciclo: ${fHr(t.reduce((s,x)=>s+x.raw,0))}`}}},
      scales:{...base().scales, x:{...base().scales.x, stacked:true}, y:{...base().scales.y, stacked:true, ticks:{color:css("--muted"), callback:v=>v+"h"}}}})});

  // por batelão (barras horizontais empilhadas)
  const bb = bats.map(b => cs.filter(c=>c.bat===b && c.h.total!=null));
  desenhar("cBat", {type:"bar", data:{labels:bats, datasets:FASES.map(f=>({...barra(f.n, bb.map(g=>media(g.map(c=>c.h[f.k])) ?? 0), f.c, "b"), borderRadius:0, borderWidth:{right:2}, borderSkipped:false, maxBarThickness:28}))},
    options:base({indexAxis:"y", interaction:{mode:"index", axis:"y", intersect:false}, plugins:{tooltip:{callbacks:{label:x=>`${x.dataset.label}: ${fHr(x.raw)}`, footer:t=>`Ciclo: ${fHr(t.reduce((s,x)=>s+x.raw,0))}`}}},
      scales:{x:{stacked:true, grid:{color:css("--grid")}, ticks:{color:css("--muted"), callback:v=>v+"h"}, border:{display:false}}, y:{stacked:true, grid:{display:false}, ticks:{color:css("--muted")}}}})});
  $("#tabBat").innerHTML = `<table class="ciclos"><tr><th>Batelão</th><th>Ciclos</th><th>Volume (m³)</th><th>Carga média</th><th>Ciclo médio</th><th>m³/dia</th></tr>${bats.map(b=>{
    const g = cs.filter(c=>c.bat===b), v = g.reduce((s,c)=>s+(c.vol!=null?volF(c):0),0);
    return `<tr><td><span class="dot" style="background:var(${COR_BAT[b]||"--s-ts12"})"></span>${esc(b)}</td><td>${g.length}</td><td>${fN(v)}</td><td>${fHr(media(g.map(c=>c.h.carga)))}</td><td>${fHr(media(g.map(c=>c.h.total)))}</td><td>${fN(v/(S.janela?.dias || 1))}</td></tr>`;}).join("")}</table>`;

  // histograma carregamento
  const passo = 2, hs = cs.map(c=>c.h.carga).filter(v=>v!=null), maxH = Math.max(12, ...hs.map(h=>Math.ceil(h/passo)*passo));
  const nb = maxH/passo, hist = Array(nb).fill(0); hs.forEach(h => hist[Math.min(nb-1, Math.floor(h/passo))]++);
  desenhar("cHist", {type:"bar", data:{labels:hist.map((_,i)=>`${i*passo}–${(i+1)*passo}h`), datasets:[barra("Ciclos", hist, "--p-carga")]},
    options:base({interaction:{mode:"index", intersect:false}, plugins:{tooltip:{callbacks:{label:x=>`${x.raw} ciclos`}}}, scales:{...base().scales, y:{...base().scales.y, ticks:{color:css("--muted"), precision:0}}}})});

  // volume por cota
  const cotas = [...new Set(S.dados.ciclos.flatMap(cotasDe))].sort((a,b)=>b-a), fracK = (c, k) => S.cota && +S.cota !== k ? 0 : fracCota(c, k);
  const vc = cotas.map(k => cs.filter(c=>c.vol!=null).reduce((s,c)=>s+volDe(c)*fracK(c,k),0));
  desenhar("cCota", {type:"bar", data:{labels:cotas.map(k=>`Platô ${k} m`), datasets:[{...barra("Volume", vc, "--s-ts12"), borderRadius:{topRight:4,bottomRight:4}, borderSkipped:"left", maxBarThickness:30}]},
    options:base({indexAxis:"y", interaction:{mode:"index", axis:"y", intersect:false}, plugins:{tooltip:{callbacks:{label:x=>`${fN(x.raw)} m³ · ${cs.filter(c=>fracK(c, cotas[x.dataIndex]) > 0).length} ciclos`}}},
      scales:{x:{grid:{color:css("--grid")}, ticks:{color:css("--muted"), callback:v=>fN(v)}, border:{display:false}, beginAtZero:true}, y:{grid:{display:false}, ticks:{color:css("--muted")}}}})});
}

/* ============ Cronograma × execução ============ */
/* a -10 Norte (B1–B30 e talude T1–T18) avança na atividade da antiga -13, que vem do cronograma sem área no mapa */
const cronAtual = () => { const c = window.CRONOGRAMA || null; c?.atividades.forEach(a => { if (a.id === "A1260") a.bloco ??= "norte10"; }); return c; };
let CR = cronAtual();            // trocado em redesenharComDadosNovos
let ZONA_DE = null, BORDAS = null;      // BORDAS: contorno de cada atividade, refeito junto com ZONA_DE
function zonaDe(q){                       // quadrante -> Activity ID (critério em gerar_cronograma.py)
  if (!CR || !window.MAPA_BASE || !q) return null;
  if (!ZONA_DE) { ZONA_DE = new Map(); BORDAS = new Map();
    for (const a of CR.atividades) if (a.bloco) for (const [k,c] of Object.entries(MAPA_BASE.malha))
      if (c.bloco === a.bloco && (!a.letras || a.letras.includes(c.letra || k.slice(-1)))) ZONA_DE.set(k, a.id); }
  return ZONA_DE.get(q) || null;
}
const ATV = () => CR ? CR.atividades.filter(a => a.tipo === "dragagem") : [];
/* atividades da baseline só com o necessário para a curva prevista {bacia, bl_ini, bl_fim, vol}: do cronograma (quem
   tem acesso) ou do resumo público (datas e volumes liberados pelo usuário em 04/12/2026; o resto do cronograma é restrito) */
const baciaAtv = a => /bacia norte/i.test(a.nome || "") ? "NORTE" : /bacia sul/i.test(a.nome || "") ? "SUL" : a.bloco?.startsWith("norte") ? "NORTE" : a.bloco ? "SUL" : null;
function ATV_BL(){
  const l = CR ? ATV().map(a => ({bacia: baciaAtv(a), bl_ini: a.bl_ini, bl_fim: a.bl_fim, vol: a.vol, cp: a.cp})) : (window.RESUMO_DRAGAGEM?.baseline_atividades || []);
  return l.filter(a => a.vol > 0 && a.bl_ini != null && a.bl_fim != null);
}
const atvPorId = id => CR?.atividades.find(a => a.id === id);
function execPorAtividade(){              // id -> Map(dia -> m³); volume do ciclo rateado entre os quadrantes
  const m = new Map(), add = (id, d, v) => { if (!m.has(id)) m.set(id, new Map()); const x = m.get(id); x.set(d, (x.get(d)||0) + v); };
  for (const c of S.dados.ciclos) {
    const r = refData(c); if (r == null || c.vol == null) continue;
    const qs = c.quads.length ? c.quads : [null], v = volDe(c) / qs.length;
    qs.forEach(q => add(zonaDe(q) || "sem", Math.floor(r), v));
  }
  return m;
}
const somaAte = (mapa, lim) => { let s = 0; if (mapa) for (const [d,v] of mapa) if (d < lim) s += v; return s; };
const fracLin = (x, a, b) => a == null || b == null ? 0 : Math.max(0, Math.min(1, (x - a) / Math.max(1, b + 1 - a)));
/* Baseline dentro de cada atividade: curva em sino (S acumulado) distribuída pelos DIAS DE TRABALHO do calendário do
   recurso de avanço do P6 (seg–sex menos as folgas; controles/dragagem.calendario_avanco). Ajustada à curva LB do P6
   (04/12/2026): erro ≤ 0,4 p.p. nos pontos de 07/11 a 31/12; a distribuição linear errava até 8 p.p.
   Sem calendário publicado, usa dias corridos. */
const SIGMA_BL = 0.18;
const erf = x => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
const sino = (() => { const g = z => 0.5 * (1 + erf((z - 0.5) / (SIGMA_BL * Math.SQRT2))), g0 = g(0), g1 = g(1);
  return t => t <= 0 ? 0 : t >= 1 ? 1 : (g(t) - g0) / (g1 - g0); })();
let CAL_UT = null;   // dias úteis acumulados: {base, acc[]} (acc[i] = dias úteis em [base, base+i))
function uteisAntes(x){                                      // nº de dias úteis de base até x (exclusivo)
  const cal = window.CALENDARIO_AVANCO;
  if (!cal) return x;
  if (!CAL_UT || CAL_UT.cal !== cal) {
    const base = d2s(2026,1,1), n = 365 * 3, fol = new Set(cal.folgas), ut = new Set(cal.uteis), acc = [0];
    for (let i = 0; i < n; i++) acc.push(acc[i] + (ut.has(s2d(base + i).getUTCDay()) && !fol.has(base + i) ? 1 : 0));
    CAL_UT = {cal, base, acc};
  }
  const i = Math.floor(x) - CAL_UT.base;
  return i <= 0 ? i : i < CAL_UT.acc.length ? CAL_UT.acc[i] : CAL_UT.acc.at(-1) + (i - CAL_UT.acc.length + 1);
}
const fracS = (x, a, b) => { if (a == null || b == null) return 0;
  const n = uteisAntes(b + 1) - uteisAntes(a); if (n <= 0) return sino(fracLin(x, a, b));
  return sino(Math.max(0, Math.min(1, (uteisAntes(x) - uteisAntes(a)) / n))); };
/* Curva diária do P6 (recurso ponderador, publicada pelo Painel Gerencial): c = [1º dia (serial), v0, v1, ...].
   Fração da atividade feita ANTES do dia x = acumulado até x-1 / total. Substitui o sino acima quando existe. */
const fracCurva = (c, x) => { let a = 0, t = 0; for (let i = 1; i < c.length; i++) { t += c[i]; if (c[0] + i - 1 < x) a += c[i]; } return t ? a / t : 0; };
const fracBL = (a, x) => a.cp ? fracCurva(a.cp, x) : fracS(x, a.bl_ini, a.bl_fim);
// tendência depois da data de status: o que falta da atividade segue a curva de tendência do P6 a partir de DS+1
const fracTend = (a, x, DS) => { if (!a.ct) return fracLin(x, Math.max(DS+1, a.ini ?? DS+1), Math.max(a.fim ?? DS, DS));
  const f0 = fracCurva(a.ct, DS+1); return f0 >= 1 ? 1 : Math.max(0, Math.min(1, (fracCurva(a.ct, x) - f0) / (1 - f0))); };
/* fração do projeto prevista na baseline no FIM do dia d: pelas atividades (quem vê o cronograma), pela curva
   publicada no resumo (público) ou, sem nada disso, linear no período da baseline */
function blFrac(d){
  const atv = ATV_BL();
  if (atv.length) return atv.reduce((s,a) => s + a.vol * fracBL(a, d+1), 0) / atv.reduce((s,a) => s + a.vol, 0);
  const B = periodoBaseline(); if (!B) return null;
  return Math.min(1, Math.max(0, (d + 1 - B.ini) / B.dias));
}
const JANELA_RITMO = 14, MIN_RITMO = 7;      // dias: média usada na projeção e mínimo de produção para projetar uma data

function curvasAtividades(ids, ex, corte){
  const atv = ATV().filter(a => ids.includes(a.id)), DS = CR.data_status;
  const exAte = (id, lim) => somaAte(ex.get(id), lim);
  const vTot = atv.reduce((s,a)=>s+(a.vol||0),0);
  const extra = ids.includes("sem") ? ["sem"] : [];
  const exT = lim => [...atv.map(a=>a.id), ...extra].reduce((s,id)=>s+exAte(id, lim), 0);
  const bl = t => atv.reduce((s,a)=>s + (a.vol||0) * fracBL(a, t+1), 0);
  const p6 = t => t + 1 <= DS + 1 ? exT(t+1) : atv.reduce((s,a) => { const e = exAte(a.id, DS+1), r = Math.max(0, (a.vol||0) - e);
      return s + e + r * fracTend(a, t+1, DS); }, 0) + extra.reduce((s,id)=>s+exAte(id, DS+1),0);
  // atividade recém-começada: a média é dos dias desde o primeiro volume, não dos 14
  const ini = Math.min(...[...atv.map(a=>a.id), ...extra].flatMap(id => [...(ex.get(id) || [])].filter(([d,v]) => v > 0 && d < corte).map(([d]) => d)));
  const dias = Math.min(JANELA_RITMO, corte - ini), E = exT(corte), ritmo = dias > 0 ? (E - exT(corte - dias)) / dias : 0;
  const fimProj = ritmo > 0 && dias >= MIN_RITMO ? corte + Math.max(0, vTot - E) / ritmo : null;
  return {atv, vTot, bl, p6, exT, E, ritmo, fimProj};
}

function renderCronograma(){
  const card = $("#cardCron");
  if (!CR) { card.style.display = "none"; return; }
  card.style.display = "";
  const ex = execPorAtividade(), corte = Math.min(S.ate, S.max) + 1, DS = CR.data_status;
  const atvs = ATV();
  // seletor da curva
  const sel = $("#sAtiv"), atual = sel.value || "total";
  sel.innerHTML = `<option value="total">Toda a dragagem</option><option value="m14">Cota -14 (3 fases)</option>` + atvs.map(a=>`<option value="${a.id}">${esc(a.rotulo)}</option>`).join("");
  sel.value = atual;
  const ids = sel.value === "total" ? [...atvs.map(a=>a.id), "sem"] : sel.value === "m14" ? ["A1240","A1241","A1242"] : [sel.value];
  const cv = curvasAtividades(ids, ex, corte);
  // eixo de tempo
  const d0 = Math.min(S.min, ...cv.atv.flatMap(a=>[a.bl_ini, a.ini]).filter(v=>v!=null));
  const d1 = Math.min(d0 + 420, Math.max(S.max, ...cv.atv.flatMap(a=>[a.bl_fim, a.fim]).filter(v=>v!=null), cv.fimProj ? Math.ceil(cv.fimProj) : 0) + 3);
  const dias = []; for (let d = d0; d <= d1; d++) dias.push(d);
  const exS = dias.map(d => d + 1 <= corte ? cv.exT(d+1) : null);
  const prS = dias.map(d => cv.ritmo > 0 && d + 1 >= corte && d <= cv.fimProj ? Math.min(cv.vTot, cv.E + cv.ritmo * (d + 1 - corte)) : null);
  // baseline e P6 só no intervalo com dados (do dia anterior ao início até o término), sem os trechos parados em 0 ou no total
  const blIni = Math.min(...cv.atv.map(a => a.bl_ini).filter(v => v != null)), blFim = Math.max(...cv.atv.map(a => a.bl_fim).filter(v => v != null));
  const p6Fim = Math.max(DS, ...cv.atv.map(a => a.fim).filter(v => v != null));
  const blS = dias.map(d => d < blIni - 1 || d > blFim ? null : cv.bl(d)), p6S = dias.map(d => d < DS || d > p6Fim ? null : cv.p6(d));
  const ds = [
    {label:"Executado", data:exS, borderColor:css("--s-ts12"), backgroundColor:css("--s-ts12"), borderWidth:2.5, pointRadius:0},
    {label:"Baseline", data:blS, borderColor:css("--muted"), borderDash:[6,4], borderWidth:1.5, pointRadius:0},
    {label:`Cronograma atual (P6, status ${fDataC(DS)})`, data:p6S, borderColor:css("--s-ts13"), borderDash:[2,3], borderWidth:2, pointRadius:0},
    {label:`Projeção no ritmo dos últimos ${JANELA_RITMO} dias`, data:prS, borderColor:css("--s-ts12"), borderDash:[6,4], borderWidth:1.5, pointRadius:0},
    {label:`Previsto (${fN(cv.vTot,2)
} m³)`, data:dias.map(()=>cv.vTot), borderColor:css("--target"), borderWidth:1, pointRadius:0},
  ];
  const iCorte = dias.indexOf(corte - 1);
  desenhar("cCurva", {type:"line", data:{labels:dias.map(fDataC), datasets:ds},
    options:base({plugins:{tooltip:{callbacks:{label:x=>x.raw==null?null:`${x.dataset.label}: ${fN(x.raw,2)
} m³ (${fN(x.raw/cv.vTot*100,2)
}%)`}}},
      scales:{...base().scales, x:{...base().scales.x, ticks:{color:css("--muted"), maxRotation:0, autoSkip:true, maxTicksLimit:10}}}}),
    plugins:[{id:"linhaCorte", afterDraw(ch){ if (iCorte < 0) return; const x = ch.scales.x.getPixelForValue(iCorte), {top,bottom} = ch.chartArea, g = ch.ctx;
      g.save(); g.strokeStyle = css("--ink"); g.globalAlpha = .35; g.setLineDash([3,3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore(); }}]});
  const bl = cv.bl(corte - 1), pct = cv.E / cv.vTot, plan = bl / cv.vTot;
  $("#cronSub").innerHTML = `Corte em <b>${fData(corte-1)}</b> (data "Até" dos filtros): executado ${fN(cv.E,2)
} m³ = <b>${fN(pct*100,2)
}%</b> · baseline previa ${fN(plan*100,2)
}% · `
    + (cv.fimProj ? `no ritmo de ${fN(cv.ritmo,2)
} m³/dia termina em <b>${fData(Math.ceil(cv.fimProj))}</b>` : cv.ritmo > 0 ? `menos de ${MIN_RITMO} dias de produção: ainda é cedo para projetar o término` : "sem produção recente para projetar");

  // Gantt + tabela por atividade
  const linhas = atvs.map(a => {
    const c1 = curvasAtividades([a.id], ex, corte), e = c1.E, p = a.vol ? e / a.vol : null, pb = a.vol ? c1.bl(corte - 1) / a.vol : null;
    return {a, e, p, pb, ritmo:c1.ritmo, proj:c1.fimProj, eDS: somaAte(ex.get(a.id), DS + 1), p6: a.ct ? fracCurva(a.ct, DS + 1) : null, pbDS: a.vol ? c1.bl(DS) / a.vol : null};
  });
  const semZona = somaAte(ex.get("sem"), corte);
  const g0 = Math.min(...atvs.flatMap(a=>[a.bl_ini, a.ini]).filter(v=>v!=null)), g1 = Math.max(...atvs.flatMap(a=>[a.bl_fim, a.fim]).filter(v=>v!=null), ...linhas.map(l=>l.proj && l.proj < g0 + 400 ? l.proj : 0)) + 2;
  const W = 1000, L = 150, R = 60, H = 30, T = 22, X = s => L + (s - g0) / (g1 - g0) * (W - L - R);
  let o = "";
  for (let d = g0; d <= g1; d++) { const x = s2d(d); if (x.getUTCDate() === 1) o += `<line x1="${X(d)}" x2="${X(d)}" y1="${T-6}" y2="${T + linhas.length*H}" stroke="var(--grid)"/><text x="${X(d)+3}" y="${T-9}" font-size="11" fill="var(--muted)">${MESES[x.getUTCMonth()]}/${String(x.getUTCFullYear()).slice(2)}</text>`; }
  linhas.forEach((l, i) => {
    const a = l.a, y = T + i*H;
    o += `<text x="0" y="${y+15}" font-size="12" fill="var(--ink)">${esc(a.rotulo)}</text>`;
    if (a.bl_ini != null) o += `<rect x="${X(a.bl_ini)}" y="${y+19}" width="${Math.max(2, X(a.bl_fim+1)-X(a.bl_ini))}" height="5" rx="2" fill="var(--muted)" opacity=".55"><title>Baseline ${fData(a.bl_ini)} – ${fData(a.bl_fim)}</title></rect>`;
    if (a.ini != null) { const x0 = X(a.ini), x1 = X(a.fim + 1), xr = X(Math.min(DS + 1, a.fim + 1));
      o += `<rect x="${x0}" y="${y+5}" width="${Math.max(2,x1-x0)}" height="12" rx="3" fill="var(--s-ts13)" opacity=".3"><title>P6 atual ${fData(a.ini)}${a.ini_real?" (real)":""} – ${fData(a.fim)}${a.fim_real?" (real)":""}</title></rect>`;
      if (a.ini_real && xr > x0) o += `<rect x="${x0}" y="${y+5}" width="${xr-x0}" height="12" rx="3" fill="var(--s-ts13)" opacity=".75"/>`;
      if (l.p != null) o += `<rect x="${x0}" y="${y+9}" width="${Math.max(0,(x1-x0)*Math.min(1,l.p))}" height="4" fill="var(--s-ts12)"/>`; }
    if (l.proj && l.proj < g1) o += `<path d="M${X(l.proj)},${y+5} l5,6 l-5,6 l-5,-6Z" fill="var(--s-ts12)"><title>Projeção no ritmo atual: ${fData(Math.ceil(l.proj))}</title></path>`;
    o += `<text x="${W-R+6}" y="${y+15}" font-size="12" fill="var(--ink)" font-weight="600">${l.p!=null?fN(l.p*100,2)
+"%":"—"}</text>`;
  });
  o += `<line x1="${X(DS+1)}" x2="${X(DS+1)}" y1="${T-6}" y2="${T+linhas.length*H}" stroke="var(--s-ts13)" stroke-dasharray="3 3"><title>Data de status do P6: ${fData(DS)}</title></line>`;
  o += `<line x1="${X(corte)}" x2="${X(corte)}" y1="${T-6}" y2="${T+linhas.length*H}" stroke="var(--ink)" opacity=".5"><title>Corte: ${fData(corte-1)}</title></line>`;
  $("#ganttCron").innerHTML = `<div class="legend"><span><i style="background:var(--muted);opacity:.55;height:5px"></i>Baseline</span><span><i style="background:var(--s-ts13);opacity:.75"></i>P6 atual (cheio = já realizado)</span><span><i style="background:var(--s-ts12);height:4px"></i>% executado</span><span>◆ projeção no ritmo atual</span><span>│ corte · ┊ status P6</span></div>
    <div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${T + linhas.length*H + 4}" style="min-width:640px;width:100%" font-family="Segoe UI,Arial,sans-serif">${o}</svg></div>`;
  const tot = linhas.reduce((s,l)=>({vol:s.vol+(l.a.vol||0), e:s.e+l.e, peso:s.peso+(l.a.peso||0), val:s.val+(l.a.peso||0)*Math.min(1,l.p||0), eDS:s.eDS+l.eDS}), {vol:0,e:0,peso:0,val:0,eDS:0});
  const sit = l => l.pb == null || l.p == null ? "" : l.p - l.pb >= -0.02 ? `<span class="tag">em dia</span>` : `<span class="tag warn">${fN((l.p-l.pb)*100,2)
}%</span>`;
  // ---- comparativo visual: avanço real (ciclos) × avanço do P6 (a curva da tendência já traz o realizado), na data de status ----
  const pc = v => Math.max(0, Math.min(100, v * 100));
  const sinal = v => v >= 0 ? "+" : "−";
  const dTag = (dv, dp) => `<span class="dtag ${dv >= 0 ? "pos" : "neg"}">${sinal(dv)}${fN(Math.abs(dv),2)
} m³ · ${sinal(dp)}${fN(Math.abs(dp*100),2)
}%</span>`;
  const rotBar = (p, txt) => `<span style="${pc(p) > 80 ? `right:${100-pc(p)}%;padding-right:6px;color:#fff` : `left:${pc(p)}%;padding-left:6px`}">${txt}</span>`;
  const barras = (pm, pr, prC, pbl) => `<div class="cmpBar">
      <div class="trk"><b class="p6" style="width:${pc(pm ?? 0)}%"></b>${rotBar(pm ?? 0, pm == null ? "Cronograma —" : `Cronograma ${fN(pm*100,2)}%`)}</div>
      <div class="trk"><b class="real" style="width:${pc(pr)}%"></b>${prC > pr + .002 ? `<b class="realC" style="left:${pc(pr)}%;width:${pc(prC)-pc(pr)}%"></b>` : ""}${rotBar(prC, `Real ${fN(pr*100,2)
}%${prC > pr + .002 ? ` → ${fN(prC*100,2)
}%` : ""}`)}</div>
      ${pbl != null ? `<i class="blm" style="left:${pc(pbl)}%" title="Baseline previa ${fN(pbl*100,2)
}% em ${fDataC(DS)}"></i>` : ""}</div>`;
  const nums = (vm, vr, vol, peso, pm, pr) => `<div class="cmpNum">
      <div><span class="sub">Cronograma</span><b>${vm == null ? "—" : fN(vm,2) + " m³"}</b></div><div><span class="sub">Real</span><b>${fN(vr,2)
} m³</b></div>
      ${vm == null ? "" : `<div class="full">${dTag(vr - vm, vol ? (vr - vm) / vol : 0)}</div>`}
      ${peso && pm != null ? `<div class="full sub">R$ ${fN(peso*Math.min(1,pm),2)
} no cronograma × R$ ${fN(peso*Math.min(1,pr),2)
} real (${sinal(pr - pm)}R$ ${fN(Math.abs(peso*(Math.min(1,pr)-Math.min(1,pm))),2)
})</div>` : ""}</div>`;
  const zonaTxt = a => a.letras ? `colunas ${[...a.letras].reverse().join(", ")}` : a.bloco === "sul5" ? "quadrantes 1–3, A1, A3 e T19 (platô -10 Sul)" : a.bloco === "norte" ? "malha Norte (9–16 e N1–N87) e área -12 Norte" : a.bloco === "norte10" ? "platô -10 Norte (B1–B30) e talude T1–T18" : "fora da malha";
  const tm = linhas.reduce((s,l)=>({vol:s.vol+(l.a.vol||0), p6:s.p6+(l.a.vol||0)*(l.p6||0), real:s.real+l.eDS, realC:s.realC+l.e, bl:s.bl+(l.a.vol||0)*(l.pbDS||0),
    vm:s.vm+(l.a.peso||0)*Math.min(1,l.p6||0), vr:s.vr+(l.a.peso||0)*Math.min(1,l.a.vol?l.eDS/l.a.vol:0)}), {vol:0,p6:0,real:0,realC:0,bl:0,vm:0,vr:0});
  $("#cmpMem").innerHTML = `<div class="cmpHead"><h3>Avanço real × cronograma</h3><div class="sub">Status do cronograma em <b>${fDataC(DS)}</b>: o avanço de cada atividade no P6 e o que os ciclos lançados mostram para cada atividade na mesma data${corte - 1 > DS ? `; a parte clara da barra azul é o real até ${fDataC(corte-1)}` : ""}</div></div>
    <div class="cmpResumo">
      <div><span class="sub">Cronograma ${fDataC(DS)}</span><b>${fN(tm.p6,2)
} m³</b><span>${fN(tm.p6/tm.vol*100,2)
}% · R$ ${fN(tm.vm,2)
}</span></div>
      <div><span class="sub">Real ${fDataC(DS)}</span><b>${fN(tm.real,2)
} m³</b><span>${fN(tm.real/tm.vol*100,2)
}% · R$ ${fN(tm.vr,2)
}</span></div>
      <div><span class="sub">Real − cronograma</span><b class="${tm.real >= tm.p6 ? "pos" : "neg"}">${sinal(tm.real - tm.p6)}${fN(Math.abs(tm.real - tm.p6),2)
} m³</b><span>${sinal(tm.vr - tm.vm)}R$ ${fN(Math.abs(tm.vr - tm.vm),2)
}</span></div>
      <div><span class="sub">Baseline previa</span><b>${fN(tm.bl,2)
} m³</b><span>${fN(tm.bl/tm.vol*100,2)
}% em ${fDataC(DS)}</span></div>
    </div>
    <div class="legend"><span><i style="background:var(--s-ts13)"></i>Cronograma (P6)</span><span><i style="background:var(--s-ts12)"></i>Real (ciclos)</span><span><i style="background:var(--ink);width:2px;height:12px"></i>Baseline previa</span></div>
    ${linhas.map(l => { const a = l.a, pm = l.p6, pr = a.vol ? l.eDS / a.vol : 0, prC = a.vol ? l.e / a.vol : 0;
      return `<div class="cmpRow"><div><b>${esc(a.rotulo)}</b><div class="sub">${a.id} · ${zonaTxt(a)}<br>previsto ${fN(a.vol,2)
} m³</div></div>
        ${barras(pm, pr, prC, l.pbDS)}${nums(pm == null ? null : pm * (a.vol || 0), l.eDS, a.vol, a.peso, pm, pr)}</div>`; }).join("")}
    <div class="cmpRow tot"><div><b>Total</b><div class="sub">previsto ${fN(tm.vol,2)
} m³</div></div>
      ${barras(tm.p6/tm.vol, tm.real/tm.vol, tm.realC/tm.vol, tm.bl/tm.vol)}${nums(tm.p6, tm.real, tm.vol, 0, 0, 0)}</div>`;
  // ---- prazos e ritmo (tabela enxuta) ----
  $("#tabCron").innerHTML = `<table class="ciclos"><thead><tr><th>Atividade</th><th>Executado em ${fDataC(corte-1)}</th><th>Baseline previa</th><th>Situação</th><th>Baseline</th><th>P6 atual</th><th>Ritmo ${JANELA_RITMO}d</th><th>Término no ritmo</th><th>Peso (R$)</th></tr></thead><tbody>
    ${linhas.map(l => { const a = l.a; return `<tr><td><b>${esc(a.rotulo)}</b></td>
      <td>${fN(l.e,2)
} m³ · <b>${l.p!=null?fN(l.p*100,2)
+"%":"—"}</b></td><td>${l.pb!=null?fN(l.pb*100,2)
+"%":"—"}</td><td>${sit(l)}</td>
      <td>${a.bl_ini!=null?`${fDataC(a.bl_ini)} – ${fDataC(a.bl_fim)}`:"—"}</td>
      <td>${a.ini!=null?`${fDataC(a.ini)}${a.ini_real?" A":""} – ${fDataC(a.fim)}${a.fim_real?" A":""}`:"—"}</td>
      <td>${l.ritmo>0?fN(l.ritmo,2)
+" m³/d":"—"}</td><td>${l.proj?fData(Math.ceil(l.proj)):l.p>=1?"concluída":"—"}</td><td>${fN(a.peso,2)
}</td></tr>`; }).join("")}
    <tr style="font-weight:600"><td>Total</td><td>${fN(tot.e,2)
} m³ · ${fN(tot.e/tot.vol*100,2)
}%</td><td colspan="6"></td><td>${fN(tot.peso,2)
}</td></tr></tbody></table>`;
  $("#cronNota").innerHTML = `Apropriação automática pelo quadrante de cada ciclo (volume ${S.vol==="aj"?"ajustado pela batimetria":"nominal"}, rateado entre os quadrantes do ciclo; filtros de bacia/batelão/cota não se aplicam aqui). `
    + `Cota -14 dividida pelas colunas a partir da laje estaqueada: Fase 01 = I, H, G · Fase 02 = F, E, D · Fase 03 = C, B, A. Novo plano (arranjo A2): toda a área -12 do lado Norte, com ou sem quadrantes (N1–N87), conta na -15 Norte; o platô -10 Sul conta na -08; o platô -10 Norte (B1–B30 e o talude T1–T18) conta na -13 Norte, que ele substitui. `
    + `Volumes previstos: informados na aba Atualizar dados; datas, pesos e avanço: cronograma P6. Baseline distribuída em curva em S dentro de cada atividade (como o P6); tendência P6 linear entre a data de status e o fim de cada atividade.`
    + (semZona > 1 ? ` ${fN(semZona,2)
} m³ de ciclos sem quadrante identificado ficam fora das atividades.` : "");
}

/* Simulação no mapa: avanço previsto pela baseline × real, por quadrante, dia a dia */
const FS = {dia:null, d0:0, d1:0};
function renderFases(){
  if (!CR || !window.MAPA_BASE || !S.dados || $("#telaCron").hidden) return;
  const G = geoMapa(), atvs = ATV();
  FS.d0 = Math.min(S.min, ...atvs.map(a => a.bl_ini).filter(v => v != null));
  FS.d1 = Math.max(S.max, ...atvs.filter(a => a.bloco).map(a => a.bl_fim).filter(v => v != null));
  if (FS.dia == null) FS.dia = Math.min(S.ate, S.max);
  FS.dia = Math.max(FS.d0, Math.min(FS.d1, FS.dia));
  const sl = $("#slF"); sl.max = FS.d1 - FS.d0; sl.value = FS.dia - FS.d0;
  const lim = FS.dia + 1;
  $("#slFLbl").innerHTML = `<b>${fData(FS.dia)}</b>` + (FS.dia > S.max ? ` · real só até ${fDataC(S.max)}` : "");
  // real por quadrante (acumulado até o dia) e quantidade de quadrantes por atividade
  const cel = new Map(), nCel = new Map();
  for (const c of S.dados.ciclos) {
    const r = refData(c); if (r == null || c.vol == null || r >= lim || !c.quads.length) continue;
    const v = volDe(c) / c.quads.length; c.quads.forEach(q => cel.set(q, (cel.get(q) || 0) + v));
  }
  G.vis.forEach(q => { const z = zonaDe(q); if (z) nCel.set(z, (nCel.get(z) || 0) + 1); });
  const ex = execPorAtividade();
  const pBL = a => fracBL(a, lim), pRe = a => a.vol ? somaAte(ex.get(a.id), lim) / a.vol : 0;
  const cores = seqCores(), nC = cores.length, cor = p => cores[Math.min(nC - 1, Math.floor(Math.min(1, p) * nC * .9999))];
  const [x0, y0, x1, y1] = G.box;
  const svg = (modo, id) => {
    let o = `<defs><clipPath id="vp${id}"><rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}"/></clipPath></defs><g clip-path="url(#vp${id})">` + G.base, rot = "";
    // áreas sem quadrantes ligadas a uma atividade: previsto pinta com o % da atividade (antes das células)
    platosAtv().forEach(({e, at}) => { const pb = modo === "bl" ? pBL(at) : 0;
      if (pb > 0.005) o += `<path d="${dPol(e.P)}" fill="${cor(pb)}" opacity=".85" pointer-events="none"/>`; });
    G.vis.forEach(q => {
      const at = atvPorId(zonaDe(q)), [cx, cy] = G.lab[q];
      const p = !at ? 0 : modo === "bl" ? pBL(at) : (cel.get(q) || 0) / ((at.vol || 1) / nCel.get(at.id));
      const fill = p > 0.005 ? cor(p) : "transparent", ct = p > 0.005 ? (luz(fill) < 0.2 ? "#fff" : "#0b1a2e") : "var(--muted)";
      o += `<g class="celF" data-q="${q}" data-p="${p}"><path d="${G.dCel(q)}" fill="${fill}" stroke="var(--cell-line)" stroke-width=".4"/></g>`;
      rot += `<text x="${cx.toFixed(1)}" y="${(cy+1.4).toFixed(1)}" text-anchor="middle" font-size="${PEQ(q) ? 3 : 3.6}" fill="${ct}" pointer-events="none"${p > 0.005 ? "" : ' opacity=".45"'}>${q}</text>`;
    });
    // platôs sem quadrantes ligados a uma atividade (REV 03: -12 Norte conta na -15 Norte): previsto pinta, real não tem ciclos
    o += rot + contornosZonas(a => fN((modo === "bl" ? pBL(a) : pRe(a)) * 100,2)
 + "%") + rotulosMapa(false) + `</g>` + norteEscala();
    return `<svg viewBox="${x0} ${y0} ${x1-x0} ${y1-y0}" font-family="Segoe UI,Arial,sans-serif">${o}</svg>`;
  };
  $("#mapBL").innerHTML = svg("bl", "BL"); $("#mapReal").innerHTML = svg("re", "RE");
  [["#mapBL", "Previsto pela baseline"], ["#mapReal", "Real até o dia"]].forEach(([sel, nome]) => $(sel).querySelectorAll(".celF").forEach(g => {
    const q = g.dataset.q, at = atvPorId(zonaDe(q));
    g.addEventListener("mousemove", e => mostrarTip(e, `<b>${q}</b> · ${at ? at.rotulo : "sem atividade"}<br>${nome}: ${fN(+g.dataset.p * 100,2)
}% do previsto do quadrante`
      + (at ? `<br>${at.rotulo}: baseline ${fN(pBL(at)*100,2)
}% · real ${fN(pRe(at)*100,2)
}%` : "")));
    g.addEventListener("mouseleave", esconderTip);
  }));
  $("#lgFasesMapa").innerHTML = cores.map((c, i) => `<span><i style="background:${c}"></i>${fN(i*100/nC,2)
}–${fN((i+1)*100/nC,2)
}%</span>`).join("")
    + `<span><i style="border:2px solid var(--s-ts13);background:none"></i>Atividade do cronograma</span>`;
  // resumo por atividade no dia
  const linhas = atvs.map(a => ({a, b:pBL(a), r:pRe(a)}));
  const vB = linhas.reduce((s,l)=>s+(l.a.vol||0)*l.b,0), vR = linhas.reduce((s,l)=>s+(l.a.vol||0)*l.r,0), vT = linhas.reduce((s,l)=>s+(l.a.vol||0),0);
  const dif = d => `<span class="tag${d < -0.02 ? " warn" : ""}">${d >= 0 ? "+" : ""}${fN(d*100,2)
}%</span>`;
  $("#tabFases").innerHTML = `<table class="ciclos"><thead><tr><th>Atividade</th><th>Baseline</th><th>Previsto no dia</th><th>Real no dia</th><th>Diferença</th></tr></thead><tbody>`
    + linhas.map(l => `<tr><td><b>${esc(l.a.rotulo)}</b></td><td>${l.a.bl_ini!=null?`${fDataC(l.a.bl_ini)} – ${fDataC(l.a.bl_fim)}`:"—"}</td><td>${fN(l.b*100,2)
}% · ${fN((l.a.vol||0)*l.b,2)
} m³</td><td>${fN(l.r*100,2)
}% · ${fN((l.a.vol||0)*l.r,2)
} m³</td><td>${dif(l.r - l.b)}</td></tr>`).join("")
    + `<tr style="font-weight:600"><td>Total</td><td></td><td>${fN(vB/vT*100,2)
}% · ${fN(vB,2)
} m³</td><td>${fN(vR/vT*100,2)
}% · ${fN(vR,2)
} m³</td><td>${dif((vR-vB)/vT)}</td></tr></tbody></table>`;
  $("#fasesNota").innerHTML = `Previsto: volume de cada atividade distribuído por igual entre os seus quadrantes e, no tempo, pela curva da baseline no P6. `
    + `Real: volume ${S.vol === "aj" ? "ajustado" : "nominal"} acumulado de cada quadrante até o dia, como % da sua cota-parte do previsto (pode passar de 100% onde houve mais de uma passada). `
    + `Toda a área -12 do lado Norte (quadrantes N1–N87) entra na -15 Norte; o platô -10 Sul, na -08. Datas dos ciclos pela ${({ini:"data de início do carregamento", fim:"data de fim do carregamento", desc:"data do despejo"})[S.ref] || "data do ciclo"}.`;
}

/* ============ Mapa ============ */
const luz = hex => { const n = parseInt(hex.replace("#",""),16), f = v => { v /= 255; return v <= .03928 ? v/12.92 : ((v+.055)/1.055)**2.4; };
  return .2126*f(n>>16&255) + .7152*f(n>>8&255) + .0722*f(n&255); };
const seqCores = () => css("--seq").split(",").map(s=>s.trim());
const tip = $("#tip");
function mostrarTip(e, html){ tip.innerHTML = html; tip.style.display = "block";
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8), y = Math.min(e.clientY + 14, innerHeight - tip.offsetHeight - 8);
  tip.style.left = x + "px"; tip.style.top = y + "px"; }
const esconderTip = () => tip.style.display = "none";

function agregarCelulas(limiteAte){
  // limiteAte: serial (exclusivo) para replay; escopo per = [de, ate], acu = [inicio, ate]
  const fimE = limiteAte ?? S.ate + 1;
  const ini = S.mEsc === "acu" ? -Infinity : S.de;
  const m = new Map();
  for (const c of S.dados.ciclos) {
    if (!passaDim(c)) continue;
    const r = refData(c); if (r == null || r < ini || r >= fimE) continue;
    const n = c.quads.length || 1;
    for (const q of c.quads) {
      if (S.bacia && baciaQ(q) && baciaQ(q) !== S.bacia) continue;     // quadrante da outra bacia
      if (S.cota && cotaQ(c, q) !== +S.cota) continue;
      const o = m.get(q) || {q, vol:0, cic:0, ult:-Infinity, cota:0, ciclos:[], bacias:{}};
      o.vol += (c.vol!=null ? volDe(c) : 0) / n; o.cic += 1; o.ult = Math.max(o.ult, r); o.cota = Math.min(o.cota, cotaQ(c, q) ?? 0);
      o.ciclos.push(c); c.bacias.forEach(b => o.bacias[b] = (o.bacias[b]||0)+1);
      m.set(q, o);
    }
  }
  return m;
}
function prepararReplay(){
  const sl = $("#slider"); const n = Math.floor(Math.min(S.ate,S.max)) - S.de;
  sl.max = Math.max(0,n); if (S.replay == null) sl.value = sl.max; else sl.value = Math.min(+sl.value, sl.max);
}
/* escala de cor + legenda, comum às duas vistas */
function escalaMapa(ag, lim){
  const cores = seqCores(), nC = cores.length, vals = [...ag.values()];
  let classe, legenda;
  if (S.mMet === "vol" || S.mMet === "cic") {
    const k = S.mMet === "vol" ? "vol" : "cic", mx = Math.max(1, ...vals.map(v=>v[k]));
    classe = o => Math.min(nC-1, Math.floor(o[k] / mx * nC));
    legenda = cores.map((c,i) => [c, S.mMet === "vol" ? `${fN(i*mx/nC)}–${fN((i+1)*mx/nC)} m³` : `${fN(i*mx/nC,1)}–${fN((i+1)*mx/nC,1)}`]);
  } else if (S.mMet === "ult") {
    const fim = lim ?? S.ate + 1, ini = S.mEsc === "acu" ? S.min : S.de, span = Math.max(1, fim - ini);
    classe = o => Math.min(nC-1, Math.floor((o.ult - ini) / span * nC));
    legenda = cores.map((c,i) => [c, i === 0 ? "mais antiga" : i === nC-1 ? "mais recente" : ""]);
  } else {
    const cs = [...new Set(S.dados.ciclos.flatMap(cotasDe))].sort((a,b)=>b-a);
    classe = o => Math.round((cs.indexOf(o.cota)+1) / cs.length * (nC-1));
    legenda = cs.map(v => [cores[Math.round((cs.indexOf(v)+1)/cs.length*(nC-1))], `${v} m`]);
  }
  return {cores, nC, classe, legenda};
}
function ligarCelulas(ag){
  $("#mapa").querySelectorAll(".cel").forEach(g => {
    const q = g.dataset.q, a = ag.get(q);
    g.addEventListener("mousemove", e => mostrarTip(e, a ? `<b>${q}</b><br>${fN(a.vol)} m³ · ${a.cic} ${a.cic === 1 ? "ciclo" : "ciclos"}<br>Última: ${fData(a.ult)}<br>Cota: ${a.cota} m` : `<b>${q}</b><br>sem dragagem ${S.mEsc==="acu"?"registrada":"no período"}`));
    g.addEventListener("mouseleave", esconderTip);
    g.addEventListener("click", () => { S.sel = q; esconderTip(); renderMapa(); renderDetalhe(); });
  });
}
function renderMapa(){
  if (window.MAPA_BASE) renderMapaReal();
  else $("#mapa").innerHTML = `<div class="sub">Base do mapa (mapa_base.js) não encontrada.</div>`;
}

/* ---------- Planta georreferenciada ---------- */

/* Zoom/arraste da planta: o estado sobrevive às re-renderizações (filtros, replay) */
const zoomMapa = {k:1, fx:.5, fy:.5};
let mapaArrastou = false;
function aplicarZoom(svg, b){
  const z = zoomMapa, lim = v => Math.min(1 - .5/z.k, Math.max(.5/z.k, v));
  z.fx = lim(z.fx); z.fy = lim(z.fy);
  const w = b[2]/z.k, h = b[3]/z.k;
  svg.setAttribute("viewBox", `${(b[0] + z.fx*b[2] - w/2).toFixed(2)} ${(b[1] + z.fy*b[3] - h/2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
  svg.style.touchAction = "pan-y";          // no toque: um dedo rola a página, dois mexem na planta
  svg.style.cursor = z.k > 1 ? "grab" : "";
  const n = $("#zNivel"); if (n) n.textContent = z.k > 1 ? `${z.k.toFixed(1).replace(".0","")}×` : "";
  const r = $("#zReset"); if (r) r.disabled = z.k === 1;
}
function zoomEm(svg, b, fator, px = .5, py = .5){   // px,py: posição na vista atual (0–1)
  const z = zoomMapa, k2 = Math.min(10, Math.max(1, z.k * fator));
  const ux = z.fx - .5/z.k + px/z.k, uy = z.fy - .5/z.k + py/z.k;
  z.fx = ux + (.5 - px)/k2; z.fy = uy + (.5 - py)/k2; z.k = k2;
  aplicarZoom(svg, b);
}
function ligarZoom(svg, b){
  aplicarZoom(svg, b);
  const pos = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left)/r.width, (e.clientY - r.top)/r.height]; };
  $("#zMais").onclick = () => zoomEm(svg, b, 1.6);
  $("#zMenos").onclick = () => zoomEm(svg, b, 1/1.6);
  $("#zReset").onclick = () => { zoomMapa.k = 1; aplicarZoom(svg, b); };
  svg.addEventListener("wheel", e => {         // Ctrl + roda (ou pinça do touchpad); roda simples rola a página
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); zoomEm(svg, b, Math.exp(-e.deltaY / 300), ...pos(e));
  }, {passive:false});
  svg.addEventListener("dblclick", e => { e.preventDefault(); zoomEm(svg, b, 2, ...pos(e)); });
  // com dois dedos o navegador não rola nem aumenta a página (igual a controles/js/gestos.js)
  ["touchstart", "touchmove"].forEach(t => svg.addEventListener(t, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, {passive:false}));
  const pts = new Map(); let ini = null;
  svg.addEventListener("pointerdown", e => {
    pts.set(e.pointerId, [e.clientX, e.clientY]); mapaArrastou = false;
    ini = {d: pts.size === 2 ? Math.hypot(...[...pts.values()].reduce((a,p)=>[a[0]-p[0], a[1]-p[1]])) : null, x: e.clientX, y: e.clientY};
  });
  svg.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return;
    const ant = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = svg.getBoundingClientRect();
    if (pts.size === 2) {                         // pinça
      const [p1, p2] = [...pts.values()], d = Math.hypot(p1[0]-p2[0], p1[1]-p2[1]);
      zoomMapa.fx -= (e.clientX - ant[0])/2 / r.width / zoomMapa.k; zoomMapa.fy -= (e.clientY - ant[1])/2 / r.height / zoomMapa.k;   // os dedos também arrastam
      if (ini && ini.d) { zoomEm(svg, b, d / ini.d, ((p1[0]+p2[0])/2 - r.left)/r.width, ((p1[1]+p2[1])/2 - r.top)/r.height); ini.d = d; }
      else ini = {d};
      mapaArrastou = true; esconderTip(); return;
    }
    if (zoomMapa.k === 1 || e.pointerType === "touch") return;
    if (!mapaArrastou && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 5) return;
    if (!mapaArrastou) svg.setPointerCapture(e.pointerId);
    mapaArrastou = true; esconderTip(); svg.style.cursor = "grabbing";
    zoomMapa.fx -= (e.clientX - ant[0]) / r.width / zoomMapa.k;
    zoomMapa.fy -= (e.clientY - ant[1]) / r.height / zoomMapa.k;
    aplicarZoom(svg, b);
  });
  const fim = e => { pts.delete(e.pointerId); if (pts.size < 2 && ini) ini.d = null; if (zoomMapa.k > 1) svg.style.cursor = "grab"; };
  svg.addEventListener("pointerup", fim); svg.addEventListener("pointercancel", fim);
  svg.addEventListener("click", e => { if (mapaArrastou) { e.stopPropagation(); mapaArrastou = false; } }, true);
}
function rotulosMapa(comDivisas = true){
  const {divisas, box:[x0], rotPlatos, yCais} = geoMapa();
  // tracejado só onde muda o platô ou a bacia, por cima das células (com os contornos das atividades ele é repetido)
  return (comDivisas ? divisas : []).map(l => `<path d="${l.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("")}" fill="none" stroke="var(--ink)" stroke-width=".8" stroke-dasharray="2.6 1.8" stroke-linejoin="round" opacity=".75" pointer-events="none"/>`).join("")
    + `<text x="${x0+6}" y="${(yCais+1.7).toFixed(1)}" font-size="4.6" font-weight="600" letter-spacing=".6" fill="var(--muted)" paint-order="stroke" stroke="var(--card)" stroke-width="1.4">CAIS SANTA DULCE DOS POBRES</text>`
    + rotPlatos.map(([x,y,cota,dentro]) => `<text x="${x.toFixed(1)}" y="${(y+5).toFixed(1)}" text-anchor="middle" font-size="${dentro ? 4.6 : 3.8}" font-weight="${dentro ? 600 : 400}" fill="var(--muted)" paint-order="stroke" stroke="var(--card)" stroke-width="${dentro ? 1.6 : 0}" pointer-events="none">Platô ${cota}${/ m /.test(cota) ? "" : " m"}${dentro ? `<tspan x="${x.toFixed(1)}" dy="5" font-size="3.4" font-weight="400">sem quadrantes ainda</tspan>` : ""}</text>`).join("");
}
function norteEscala(){
  const {Vd, box:[x0, , x1, y1]} = geoMapa(), nv = Vd(0, 1), ang = Math.atan2(nv[1], nv[0])*180/Math.PI + 90;
  return `<g transform="translate(${x1-12},${y1-14}) rotate(${ang.toFixed(1)})"><path d="M0,-7 L3,4 L0,2 L-3,4Z" fill="var(--ink)"/><text y="-9" text-anchor="middle" font-size="5" fill="var(--ink)" transform="rotate(${(-ang).toFixed(1)} 0 -10)">N</text></g>`
    + `<g transform="translate(${x0+8},${y1-8})"><line x1="0" x2="20" stroke="var(--ink)" stroke-width=".8"/><line x1="0" x2="0" y1="-1.5" y2="1.5" stroke="var(--ink)" stroke-width=".8"/><line x1="20" x2="20" y1="-1.5" y2="1.5" stroke="var(--ink)" stroke-width=".8"/><text x="10" y="-3" text-anchor="middle" font-size="4" fill="var(--ink)">20 m</text></g>`;
}
/* platôs sem quadrantes que entram numa atividade (mapa_base: platô com "bloco"; atividade do bloco sem "letras") */
const platosAtv = () => geoMapa().extras.map(e => ({e, at: ATV().find(a => a.bloco === e.bloco && !a.letras)})).filter(x => x.at);
const dPol = P => P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("") + "Z";
/* borda externa das células de uma atividade: fica o trecho de aresta que não tem outra célula dela do lado de fora */
function bordaZona(id, qs){
  if (BORDAS.has(id)) return BORDAS.get(id);
  const {poly, dentroPol} = geoMapa(), ext = platosAtv().filter(x => x.at.id === id).map(x => x.e.P);
  const caixa = P => { const x = P.map(p => p[0]), y = P.map(p => p[1]); return [Math.min(...x) - 1, Math.min(...y) - 1, Math.max(...x) + 1, Math.max(...y) + 1]; };
  const fs = qs.map(q => { const P = poly[q], A = P.reduce((t, [x, y], i) => { const [u, v] = P[(i+1) % P.length]; return t + x*v - u*y; }, 0);
    const Q = A < 0 ? [...P].reverse() : P; return {P: Q, c: caixa(Q)}; });        // todas no mesmo sentido: o lado de fora é sempre o mesmo
  const trechos = [];
  fs.forEach(f => { const viz = fs.filter(g => g !== f && g.c[0] < f.c[2] && f.c[0] < g.c[2] && g.c[1] < f.c[3] && f.c[1] < g.c[3]);
    f.P.forEach((a, i) => { const b = f.P[(i+1) % f.P.length], dx = b[0]-a[0], dy = b[1]-a[1], L = Math.hypot(dx, dy); if (L < .05) return;
      // vértice de vizinha no meio da aresta parte a aresta ali
      const ts = [0, ...viz.flatMap(g => g.P).filter(p => Math.abs((p[0]-a[0])*dy - (p[1]-a[1])*dx) / L < .3).map(p => ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / (L*L)).filter(t => t*L > .3 && (1-t)*L > .3).sort((x, y) => x - y), 1];
      const em = (t, d) => [a[0] + dx*t + dy/L*d, a[1] + dy*t - dx/L*d];
      for (let k = 1; k < ts.length; k++) { if ((ts[k]-ts[k-1])*L < .1) continue; const m = (ts[k]+ts[k-1]) / 2;
        if (!viz.some(g => dentroPol(em(m, .4), g.P)) && !ext.some(P => dentroPol(em(m, 1.5), P))) trechos.push([em(ts[k-1], 0), em(ts[k], 0)]); } }); });
  let d = "";                                        // emenda os trechos; vão de célula sem nome no desenho fecha em linha reta (Z)
  while (trechos.length) { const l = trechos.pop();
    for (;;) { const f = l.at(-1), k = trechos.findIndex(t => Math.hypot(t[0][0]-f[0], t[0][1]-f[1]) < .6); if (k < 0) break; l.push(trechos.splice(k, 1)[0][1]); }
    for (;;) { const k = trechos.findIndex(t => Math.hypot(t[1][0]-l[0][0], t[1][1]-l[0][1]) < .6); if (k < 0) break; l.unshift(trechos.splice(k, 1)[0][0]); }
    d += l.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join("") + "Z"; }
  BORDAS.set(id, d); return d;
}
/* contorno de cada atividade e rótulo; txt(at) = 2ª linha opcional */
function contornosZonas(txt){
  const {vis, rotPlatos, poly} = geoMapa();
  let o = "";
  ATV().forEach(at => {
    const qs = vis.filter(q => zonaDe(q) === at.id); if (!qs.length) return;
    o += `<path d="${bordaZona(at.id, qs)}" fill="none" stroke="var(--s-ts13)" stroke-width="1" stroke-linejoin="miter" pointer-events="none"/>`;
    // rótulo centrado na borda de cima (fases da -14 e -15, encostadas no cais) ou na de baixo (demais),
    // sob os quadrantes que tocam essa borda — fora das células e dos rótulos dos platôs
    const vs = [...qs.flatMap(q => poly[q]), ...platosAtv().filter(x => x.at.id === at.id).flatMap(x => x.e.P)], t2 = txt ? txt(at) : "", acima = at.bloco === "sul" || at.bloco === "norte";
    const yb = acima ? Math.min(...vs.map(p=>p[1])) : Math.max(...vs.map(p=>p[1]));
    const borda = vs.filter(p => Math.abs(p[1] - yb) < 4), xm = (Math.min(...borda.map(p=>p[0])) + Math.max(...borda.map(p=>p[0]))) / 2;
    let yl;
    if (acima) yl = yb - 1.6 - (t2 ? 4.6 : 0);
    else { yl = yb + 4.6; if (rotPlatos.some(([px,py]) => Math.abs(px - xm) < 22 && Math.abs(py + 5 - yl) < 4)) yl += 5; }
    o += `<text x="${xm.toFixed(1)}" y="${yl.toFixed(1)}" text-anchor="middle" font-size="3.8" font-weight="600" fill="var(--s-ts13)" pointer-events="none">${at.rotulo}${t2 ? `<tspan x="${xm.toFixed(1)}" dy="4.6" font-weight="700">${t2}</tspan>` : ""}</text>`;
  });
  return o;
}
/* geometria da planta, comum ao mapa do Painel e aos mapas do Cronograma */
let GEO = null;
const PEQ = q => geoMapa().pequenas.has(q);
function geoMapa(){
  if (GEO) return GEO;
  const B = window.MAPA_BASE, M = B.malha;
  const a = B.angulo * Math.PI/180, nH = [Math.cos(a), Math.sin(a)], lH = [nH[1], -nH[0]];
  const O = M["4E"].c;
  // vista: x = ao longo do cais (norte à direita), y = afastando do cais (cais no topo)
  const Vd = (dx, dy) => [-(dx*lH[0]+dy*lH[1]), dx*nH[0]+dy*nH[1]];
  const V = p => Vd(p[0]-O[0], p[1]-O[1]);
  const vis = Object.keys(M);
  const todos = [...vis.flatMap(q => M[q].p), ...B.camadas.plato.flatMap(p=>p.p), ...B.camadas.crista.flatMap(p=>p.p)].map(V);
  const x0 = Math.min(...todos.map(p=>p[0]))-14, x1 = Math.max(...todos.map(p=>p[0]))+14;
  const yCaisT = B.camadas.cais.flatMap(c => c.p).map(V).map(p => p[1]);   // o cais corre ao longo de x: basta a altura dele
  const y0 = Math.min(...todos.map(p=>p[1]), ...yCaisT)-6, y1 = Math.max(...todos.map(p=>p[1]))+14;
  const pth = (pts, fechar) => pts.map((p,i)=>{ const [x,y]=V(p); return `${i?"L":"M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join("") + (fechar ? "Z" : "");
  let base = `<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="var(--card)"/>`;
  // área de dragagem (dentro da crista do talude) num tom de água bem leve; as curvas batimétricas antigas não entram (poluíam)
  base += `<defs><pattern id="hFut" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line y2="3" stroke="var(--muted)" stroke-width=".35" opacity=".5"/></pattern></defs>`;
  B.camadas.crista.forEach(c => base += `<path d="${pth(c.p,true)}" fill="color-mix(in srgb,var(--brand) 6%,var(--card))" stroke="none"/>`);
  // fundo (painel/fundo.js): cais igual ao do controle de estacas e beira da água/península (0 m) só como contorno leve
  const F = window.MAPA_FUNDO;
  if (F) { const e = Vd(F.E0-O[0], F.N0-O[1]), m = [-lH[0], nH[0], -lH[1], nH[1], e[0], e[1]].map(v => +v.toFixed(6));
    base += `<path d="${pth(F.margem)}" fill="none" stroke="var(--muted)" stroke-width=".6" vector-effect="non-scaling-stroke" opacity=".35"/>`
      + `<path transform="matrix(${m.join(" ")})" d="${F.cais}" fill="none" stroke="var(--muted)" stroke-width=".6" vector-effect="non-scaling-stroke" opacity=".45"/>`; }
  else B.camadas.cais.forEach(c => base += `<path d="${pth(c.p,true)}" fill="var(--cell-line)" opacity=".7"/>`);
  (B.camadas.talude||[]).forEach(c => base += `<path d="${pth(c.p)}" fill="none" stroke="var(--muted)" stroke-width=".3" opacity=".35" stroke-linecap="round"/>`);
  B.camadas.crista.forEach(c => base += `<path d="${pth(c.p,true)}" fill="none" stroke="var(--muted)" stroke-width=".6" opacity=".7" stroke-linejoin="round"/>`);
  // platôs: só o fundo (as divisas vão tracejadas em rotulosMapa); o que ainda não tem quadrantes (-10 Norte) leva hachura
  const dentroPol = ([x, y], P) => { let d = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < P[i][0] + (y - P[i][1]) * (P[j][0] - P[i][0]) / (P[j][1] - P[i][1])) d = !d;
    return d; };
  const temCel = c => vis.some(q => dentroPol(M[q].c, c.p));
  B.camadas.plato.forEach(c => base += `<path d="${pth(c.p,true)}" fill="${temCel(c) ? "var(--card)" : "url(#hFut)"}" opacity=".9"/>`);
  const cenV = vis.map(q => V(M[q].c));
  const rotPlatos = B.camadas.plato.map(c => { const v = c.p.slice(0,-1).map(V), nome = c.cota + (c.nome ? ` m ${c.nome}` : "");
      if (!temCel(c)) { let A = 0, cx = 0, cy = 0;                     // centroide de área (o platô é alongado)
        v.forEach((p, i) => { const q = v[(i+1) % v.length], k = p[0]*q[1] - q[0]*p[1]; A += k; cx += (p[0]+q[0])*k; cy += (p[1]+q[1])*k; });
        return [cx / (3*A), cy / (3*A) - 5, nome, true]; }
      if (cenV.filter(([x, y]) => dentroPol([x, y], v)).length > 30) return null;   // platô da bacia toda (-12): sem rótulo
      const y = Math.max(...v.map(p=>p[1])), b = v.filter(p => p[1] > y - 4); return [b.reduce((s,p)=>s+p[0],0)/b.length, y, nome]; })
    .filter(Boolean).filter(([x, y, , dentro]) => dentro || !cenV.some(([cx, cy]) => Math.abs(cx - x) < 16 && Math.abs(cy - y - 4) < 7));
  const poly = Object.fromEntries(vis.map(q => [q, M[q].p.map(V)]));
  const cen = Object.fromEntries(vis.map(q => [q, V(M[q].c)]));
  const corta = (P, m, d) => {           // mantém (p - m)·d <= 0 (Sutherland–Hodgman, um semiplano)
    const f = p => (p[0]-m[0])*d[0] + (p[1]-m[1])*d[1], out = [];
    P.forEach((a, i) => { const b = P[(i+1) % P.length], fa = f(a), fb = f(b);
      if (fa <= 0) out.push(a);
      if ((fa < 0) !== (fb < 0) && fa !== fb) { const t = fa / (fa - fb); out.push([a[0] + t*(b[0]-a[0]), a[1] + t*(b[1]-a[1])]); } });
    return out;
  };
  const area = P => Math.abs(P.reduce((s, [x, y], i) => { const [u, v] = P[(i+1) % P.length]; return s + x*v - u*y; }, 0)) / 2;
  const pequenas = new Set(vis.filter(q => area(poly[q]) < 80));          // cortadas pela borda ou pelo talude: rótulo menor
  // áreas sem quadrantes que contam numa atividade: o platô -12 do lado Norte (à direita da malha Sul) vai na -15 Norte;
  // o platô -10 Sul vai na atividade dos quadrantes 1–3 (antigo platô -5). O -10 Norte, na antiga -13 (ver cronAtual).
  const xSul = Math.max(...vis.filter(q => M[q].bloco.startsWith("sul")).flatMap(q => poly[q].map(p => p[0])));
  const p12 = B.camadas.plato.find(c => c.cota === "-12" && !c.nome), [p10s, p10n] = ["Sul", "Norte"].map(n => B.camadas.plato.find(c => c.nome === n));
  const extras = [p12 && {bloco: "norte", P: corta(p12.p.slice(0, -1).map(V), [xSul, 0], [-1, 0])},
    p10s && {bloco: "sul5", P: p10s.p.slice(0, -1).map(V)}, p10n && {bloco: "norte10", P: p10n.p.slice(0, -1).map(V)}].filter(e => e && e.P.length > 2);
  // divisas: trechos da borda da -12 encostados em célula de outro platô, e a reta entre as bacias dentro da -12
  const divisas = [];
  if (p12) {
    const P = p12.p.slice(0, -1).map(V), outras = vis.filter(q => /^(norte10|sul5)$/.test(M[q].bloco)).map(q => poly[q]);
    let l = null;
    P.forEach((a, i) => { const b = P[(i+1) % P.length], L = Math.hypot(b[0]-a[0], b[1]-a[1]), n = Math.ceil(L), nx = (b[1]-a[1])/L*1.5, ny = (a[0]-b[0])/L*1.5;
      for (let k = 0; k <= n; k++) { const p = [a[0]+(b[0]-a[0])*k/n, a[1]+(b[1]-a[1])*k/n];
        if (outras.some(Q => dentroPol([p[0]+nx, p[1]+ny], Q) || dentroPol([p[0]-nx, p[1]-ny], Q))) { if (!l) divisas.push(l = []); l.push(p); } else l = null; } });
    const ys = P.flatMap((a, i) => { const b = P[(i+1) % P.length]; return (a[0] < xSul) !== (b[0] < xSul) ? [a[1] + (xSul-a[0]) / (b[0]-a[0]) * (b[1]-a[1])] : []; }).sort((a, b) => a - b);
    if (ys.length > 1) divisas.push([[xSul, ys[0]], [xSul, ys[1]]]);
  }
  const yc = B.camadas.cais.flatMap(c => c.p).map(V).map(p => p[1]).filter(y => y >= y0), yCais = yc.length ? (Math.min(...yc) + Math.max(...yc)) / 2 : y0 + 9;
  const dCel = q => { const [cx, cy] = cen[q];
    return poly[q].map(([x,y],i) => `${i?"L":"M"}${(cx+(x-cx)*.93).toFixed(2)},${(cy+(y-cy)*.93).toFixed(2)}`).join("") + "Z"; };
  return GEO = {B, M, V, Vd, vis, box:[x0, y0, x1, y1], pth, base, rotPlatos, dCel, dentroPol, lab: cen, poly, pequenas, semCel: B.camadas.plato.some(c => !temCel(c)), extras, divisas, yCais};
}
function renderMapaReal(){
  const {B, M, V, Vd, vis, box:[x0, y0, x1, y1], base, rotPlatos, dCel: dCelQ, lab, semCel} = geoMapa();
  const lim = S.replay != null ? S.de + S.replay + 1 : null, dia = S.replay != null ? S.de + S.replay : null;
  const ag = agregarCelulas(lim), {cores, nC, classe, legenda} = escalaMapa(ag, lim);
  const noDado = new Set(S.dados.ciclos.flatMap(c=>c.quads));
  let o = `<defs><clipPath id="vp"><rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}"/></clipPath></defs><g clip-path="url(#vp)">` + base;
  let rot = "";
  vis.forEach(q => {
    const c = M[q], ag1 = ag.get(q), [cx, cy] = lab[q];
    const dCel = dCelQ(q);
    const fill = ag1 ? cores[classe(ag1)] : "transparent";
    const hoje = dia != null && ag1 && ag1.ciclos.some(cc => Math.floor(refData(cc)) === dia);
    const sel = S.sel === q;
    const corTxt = ag1 ? (luz(fill) < 0.2 ? "#fff" : "#0b1a2e") : "var(--muted)";
    o += `<g class="cel" data-q="${q}" role="button" aria-label="Quadrante ${q}"><path d="${dCel}" stroke-linejoin="round" fill="${fill}" stroke="${hoje||sel ? "var(--ink)" : "var(--cell-line)"}" stroke-width="${hoje||sel ? 1.2 : .4}"/></g>`;
    rot += `<text x="${cx.toFixed(1)}" y="${(cy+1.4).toFixed(1)}" text-anchor="middle" font-size="${PEQ(q) ? 3 : 3.6}" fill="${corTxt}" pointer-events="none" ${ag1||noDado.has(q)?"":'opacity=".45"'}>${q}</text>`;
  });
  o += rot + rotulosMapa() + `</g>` + norteEscala();
  const naoLoc = [...noDado].filter(q => !M[q]);
  const lgH = `<div class="legend" style="margin-top:8px">${legenda.map(([c,t])=>`<span><i style="background:${c}"></i>${t}</span>`).join("")}
    <span><i style="background:var(--card);border:1px dashed var(--ink)"></i>Divisa de platô ou bacia</span>
    ${semCel ? '<span><i style="background:repeating-linear-gradient(45deg,var(--muted) 0 1px,transparent 1px 4px);border:1px dashed var(--muted);opacity:.7"></i>Área sem quadrantes</span>' : ""}
    <span><i style="background:color-mix(in srgb,var(--brand) 6%,var(--card));border:1px solid var(--muted)"></i>Talude</span>
    ${window.MAPA_FUNDO ? "" : '<span><i style="background:var(--cell-line)"></i>Cais</span>'}    ${dia!=null?'<span><i style="border:2px solid var(--ink)"></i>dragado no dia</span>':""}</div>`;
  $("#mapa").innerHTML = `<div class="mapaZoom"><svg tabindex="0" data-setas=".cel" aria-label="Mapa dos quadrantes: setas andam entre eles, Enter mostra o detalhe" viewBox="${x0} ${y0} ${x1-x0} ${y1-y0}" font-family="Segoe UI,Arial,sans-serif">${o}</svg>
    <div class="zbtn"><button class="btn" id="zMais" title="Aproximar" aria-label="Aproximar">+</button><button class="btn" id="zMenos" title="Afastar" aria-label="Afastar">−</button><button class="btn" id="zReset" title="Ver tudo" aria-label="Ver tudo">⤢</button><span id="zNivel"></span></div></div>` + lgH;
  ligarZoom($("#mapa svg"), [x0, y0, x1-x0, y1-y0]);
  const met = {vol:"volume", cic:"nº de ciclos", ult:"data da última dragagem", cota:"cota mais profunda"}[S.mMet];
  $("#mapaSub").textContent = `Cor = ${met} · ${S.mEsc === "acu" ? "acumulado desde o início" : "somente no período"}${dia!=null ? " · até " + fData(dia) : ""} · ${ag.size} quadrantes com dragagem`
    + (naoLoc.length ? ` Quadrantes fora da malha: ${naoLoc.join(", ")}.` : "");
  ligarCelulas(ag);
}

function renderDetalhe(){
  const el = $("#detalhe");
  if (!S.sel) { el.innerHTML = `<div class="sub so-tela">${matchMedia("(pointer:coarse)").matches ? "Toque num quadrante para ver os ciclos. Use dois dedos para aproximar e mover o mapa." : "Clique num quadrante para ver os ciclos."}</div>` + resumoTop(); return; }
  const cs = S.dados.ciclos.filter(c => c.quads.includes(S.sel)).sort((a,b)=>refData(a)-refData(b));
  const vol = cs.reduce((s,c)=>s+(c.vol!=null?volDe(c):0)/(c.quads.length||1),0);
  el.innerHTML = `<div class="head"><h2>Quadrante ${S.sel}</h2><button class="btn" id="limpaSel">×</button></div>
    <div class="sub">${cs.length} ${cs.length === 1 ? "ciclo" : "ciclos"} na obra · ${fN(vol)} m³ (rateado) · cotas ${[...new Set(cs.map(c=>cotaQ(c, S.sel)))].join(", ")} m</div>
    <table><tr><th>Ciclo</th><th>Data</th><th>Bat.</th><th>Cota</th><th>Quadrantes</th></tr>
    ${cs.map(c=>`<tr style="${noPeriodo(c)?"":"opacity:.5"}"><td>${c.n}</td><td>${fDataC(refData(c))}</td><td>${esc(c.bat)}</td><td>${esc(cotaQ(c, S.sel))}</td><td>${esc(c.quadTxt)}</td></tr>`).join("")}</table>
    <div class="nota">Esmaecidos: fora do período selecionado.</div>`;
  $("#limpaSel").onclick = () => { S.sel = null; renderDetalhe(); };
}
function resumoTop(){
  const ag = [...agregarCelulas().values()].sort((a,b)=>b.vol-a.vol).slice(0,12);
  if (!ag.length) return "";
  return `<h2 style="margin-top:6px">Quadrantes com mais volume</h2><table><tr><th>Quadrante</th><th>m³</th><th>Ciclos</th><th>Última</th></tr>
    ${ag.map(a=>`<tr><td>${a.q}</td><td>${fN(a.vol)}</td><td>${a.cic}</td><td>${fDataC(a.ult)}</td></tr>`).join("")}</table>`;
}

/* ============ Gantt ============ */
function renderGantt(cs){
  const bats = [...new Set(S.dados.ciclos.map(c=>c.bat))].sort();
  const ini = S.de, fim = Math.min(S.ate, S.max) + 1, span = fim - ini;
  const larg = Math.max(900, Math.min(4000, span * 60)), L = 60, lane = 34, T = 22;
  const x = s => L + (s - ini) / span * (larg - L - 10);
  let o = "";
  const passoDias = span > 60 ? 7 : span > 20 ? 2 : 1;
  for (let d = ini; d <= fim; d++) {
    if ((d - ini) % passoDias === 0) o += `<line x1="${x(d)}" x2="${x(d)}" y1="${T-4}" y2="${T + bats.length*lane}" stroke="var(--grid)"/><text x="${x(d)+2}" y="${T-8}" font-size="10" fill="var(--muted)">${fDataC(d)}</text>`;
  }
  bats.forEach((b,i) => {
    const y = T + i*lane + 6;
    o += `<text x="${L-8}" y="${y+15}" text-anchor="end" font-size="12" fill="var(--ink)">${esc(b)}</text>`;
    cs.filter(c=>c.bat===b).forEach(c => {
      const pts = [["carga",c.t.ini,c.t.fim],["espera",c.t.fim,c.t.sai],["viagem",c.t.sai,c.t.des],["retorno",c.t.des,c.t.ret]];
      pts.forEach(([k,a,z]) => { if (a==null || z==null || z<a || z-a>3) return;
        const f = FASES.find(f=>f.k===k), x1 = Math.max(L, x(a)), x2 = Math.min(larg-10, x(z)); if (x2 <= x1) return;
        o += `<rect class="gseg" data-n="${c.n}" x="${x1}" y="${y}" width="${Math.max(1, x2-x1-1)}" height="20" rx="2" fill="var(${f.c})"><title></title></rect>`; });
      if (c.t.ini != null && c.t.fim == null) o += `<rect x="${x(c.t.ini)}" y="${y}" width="6" height="20" fill="var(--p-carga)" opacity=".5"/>`;
      if (c.t.ini != null && x(c.t.ini) > L) o += `<text x="${x(c.t.ini)+2}" y="${y+14}" font-size="10" fill="#fff" pointer-events="none">${(c.h.carga ?? 0) / 24 / span * (larg-L) > 18 ? c.n : ""}</text>`;
    });
  });
  const h = T + bats.length*lane + 8;
  $("#gantt").innerHTML = `<div style="overflow-x:auto"><svg viewBox="0 0 ${larg} ${h}" style="min-width:${Math.min(larg,1400)}px" font-family="Segoe UI,Arial,sans-serif">${o}</svg></div>`;
  const porN = new Map(S.dados.ciclos.map(c=>[String(c.n),c]));
  $("#gantt").querySelectorAll(".gseg").forEach(r => {
    const c = porN.get(r.dataset.n);
    r.addEventListener("mousemove", e => mostrarTip(e, `<b>Ciclo ${c.n}</b> · ${esc(c.bat)} · ${esc(c.baciaTxt)}<br>Quadrantes: ${esc(c.quadTxt)}<br>Carga: ${fDH(c.t.ini)} → ${fDH(c.t.fim)} (${fHr(c.h.carga)})<br>Saída ${fDH(c.t.sai)} · Despejo ${fDH(c.t.des)}<br>Retorno ${fDH(c.t.ret)} · Ciclo ${fHr(c.h.total)}`));
    r.addEventListener("mouseleave", esconderTip);
  });
}

/* ============ Tabela ============ */
const COLS = [
  ["n","Ciclo",c=>c.n],["baciaTxt","Bacia",c=>c.baciaTxt],["quadTxt","Quadrantes",c=>c.quadTxt],["cota","Cota",c=>c.cotas ? c.orig.cotas : c.cota],["bat","Batelão",c=>c.bat],
  ["ini","Início carga",c=>c.t.ini,fDH],["fim","Fim carga",c=>c.t.fim,fDH],["carga","Carga",c=>c.h.carga,fHr],["espera","Espera",c=>c.h.espera,fHr],
  ["sai","Saída",c=>c.t.sai,fDH],["des","Despejo",c=>c.t.des,fDH],["ret","Retorno",c=>c.t.ret,fDH],["total","Ciclo",c=>c.h.total,fHr],
  ["vol","Volume (m³)",c=>c.vol!=null?volDe(c):null,v=>fN(v)],["status","Situação",c=>c.status],
];
const esc = s => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");
function renderBatimetrias(){
  const P = S.dados.bat, porB = new Map(P.per.map(p => [p.b, p]));
  const pct = f => f ? fN(f * 100, 1) + "%" : "—";
  const linhas = BAT.map((b, i) => { const p = porB.get(b);
    const periodo = p ? (p.de === -Infinity ? `início até ${fData(p.ate - 1)}` : `${fData(p.de)} a ${fData(p.ate - 1)}`) : "—";
    return `<tr data-i="${i}">
      <td><input type="date" data-k="data" value="${b.data != null ? fIso(b.data) : ""}"></td>
      <td><input type="number" data-k="volume" min="0" step="0.1" value="${b.volume ?? ""}" style="width:110px"></td>
      <td><select data-k="tipo"><option value="acumulado"${b.tipo !== "periodo" ? " selected" : ""}>acumulado desde o início</option><option value="periodo"${b.tipo === "periodo" ? " selected" : ""}>só do período</option></select></td>
      <td>${periodo}</td><td>${p ? fN(p.n) : "—"}</td><td>${p ? fN(p.nom) : "—"}</td><td>${p ? fN(p.medido, 1) : "—"}</td>
      <td><b>${pct(p?.fator)}</b>${p && !p.fator ? ` <span class="tag warn">sem ciclos ou volume inválido</span>` : ""}</td>
      <td><input data-k="obs" value="${esc(b.obs || "")}" placeholder="ex.: LH_02" style="width:120px"></td>
      <td><button class="btn" data-del="${i}" title="Remover">✕</button></td></tr>`; }).join("");
  const depois = P.desde != null ? `<tr><td colspan="3" style="color:var(--muted)">depois da última batimetria</td><td>a partir de ${fData(P.desde)}</td><td>${fN(P.nDepois)}</td><td>${fN(P.nomDepois)}</td><td>—</td><td><b>${pct(P.fAcu)}</b> <span class="tag">fator acumulado (estimativa)</span></td><td colspan="2"></td></tr>` : "";
  $("#batTab").innerHTML = BAT.length ? `<table class="ciclos batTab"><thead><tr><th>Data da batimetria</th><th>Volume medido (m³)</th><th>O valor é</th><th>Período corrigido</th><th>Ciclos</th><th>Nominal (m³)</th><th>Medido no período (m³)</th><th>Fator</th><th>Obs.</th><th></th></tr></thead><tbody>${linhas}${depois}</tbody></table>`
    : `<p class="nota">Nenhuma batimetria cadastrada: o volume ajustado fica sem correção.</p>`;
  const alterado = BAT_SALVA == null ? BAT.length > 0 : batJson(BAT) !== BAT_SALVA;
  $("#batEstado").innerHTML = BAT.some(b => b.legado) && BAT_SALVA == null
    ? `<span class="tag warn">ainda não salvo</span> A primeira linha veio do Controle de Dragagem (${fN(S.dados.cfg.batimetria,1)} m³ ÷ ${fN(S.dados.cfg.acumulado)} m³ nominais); a data foi estimada pelo dia em que o nominal atingiu esse acumulado. Confira e salve.`
    : alterado ? `<span class="tag warn">alterações não salvas</span> O painel já mostra o resultado; salve para publicar.` : `<span class="ok">Publicado.</span>`;
  $("#batTab").querySelectorAll("[data-k]").forEach(el => el.onchange = () => {
    const b = BAT[+el.closest("tr").dataset.i], k = el.dataset.k;
    b[k] = k === "data" ? (el.value ? iso2s(el.value) : null) : k === "volume" ? (el.value === "" ? null : +el.value) : el.value;
    delete b.legado; aplicarBatimetrias(); render();
  });
  $("#batTab").querySelectorAll("[data-del]").forEach(el => el.onclick = () => { BAT.splice(+el.dataset.del, 1); aplicarBatimetrias(); render(); });
}
const FATOR_OK = [0.5, 1.1];                       // medido ÷ nominal esperado (até hoje, cerca de 0,83)
function validarBatimetrias(){
  const l = [...BAT].sort((a,b) => (a.data ?? 0) - (b.data ?? 0)), erros = [];
  l.forEach((b, i) => {
    if (b.data == null) erros.push("há batimetria sem data");
    else if (b.data > Date.now() / 864e5 + 25569) erros.push(`a batimetria de ${fData(b.data)} está no futuro`);
    if (!(b.volume > 0)) erros.push(`batimetria de ${b.data != null ? fData(b.data) : "?"} sem volume`);
    if (i && b.data != null && b.data === l[i-1].data) erros.push(`duas batimetrias em ${fData(b.data)}`);
  });
  S.dados.bat.per.forEach(p => { if (p.medido <= 0) erros.push(`a batimetria de ${fData(p.ate)} é acumulada e não é maior que a anterior`); });
  return [...new Set(erros)];
}
if (EDICAO) {
  $("#btnBatAdd").onclick = () => {
    const ult = [...BAT].sort((a,b) => (b.data ?? 0) - (a.data ?? 0))[0];
    BAT.push({data: Math.min(S.max + 1, Math.floor(Date.now() / 864e5) + 25569), volume: null, tipo: ult?.tipo || "acumulado", obs: ""});
    aplicarBatimetrias(); render();
  };
  $("#btnBatSalvar").onclick = async () => {
    const erros = validarBatimetrias(), res = $("#batRes");
    if (erros.length) { res.innerHTML = `<span class="erro">Não salvo:</span> ${erros.map(esc).join("; ")}.`; return; }
    // um dígito a mais ou "acumulado" trocado por "período" muda o volume de todos os ciclos
    const fora = S.dados.bat.per.filter(p => p.fator != null && (p.fator < FATOR_OK[0] || p.fator > FATOR_OK[1]));
    if (fora.length && !confirm(`Fator fora do comum:\n\n${fora.map(p => `${fData(p.ate)}: ${fN(p.fator * 100, 1)}%`).join("\n")}\n\nConfira o volume e se ele é acumulado ou só do período. Salvar assim mesmo?`)) return;
    if (!window.FB) { res.innerHTML = `<span class="erro">Não foi possível acessar os dados publicados.</span>`; return; }
    if (!window.FB.salvarBatimetrias) { res.innerHTML = `<span class="erro">O navegador está com uma versão antiga da página em cache.</span> Recarregue com Ctrl+Shift+R e tente de novo.`; return; }
    const btn = $("#btnBatSalvar"); btn.disabled = true; res.textContent = "Salvando…";
    try {
      BAT.sort((a,b) => a.data - b.data).forEach(b => delete b.legado);
      const r = await window.FB.salvarBatimetrias(BAT.map(b => ({data: fIso(b.data), volume: b.volume, tipo: b.tipo, obs: b.obs || null})), BAT_VISTAS);
      BAT_VISTAS = r.vistas;
      BAT_SALVA = batJson(BAT); res.innerHTML = `<span class="ok">Salvo</span> (${BAT.length} ${BAT.length === 1 ? "batimetria" : "batimetrias"}).`; render();
    } catch (e) { res.innerHTML = `<span class="erro">Erro ao salvar:</span> ${esc(e.message || e)}`; }
    finally { btn.disabled = false; }
  };
}
function renderTabela(cs){
  const {k,d} = S.sort, val = k === "cota" ? c => c.cota : COLS.find(c=>c[0]===k)[2];
  const ord = [...cs].sort((a,b)=>{ const x = val(a), y = val(b); if (x==null) return 1; if (y==null) return -1; return (x>y?1:x<y?-1:0)*d; });
  $("#subTab").textContent = `${cs.length} ciclos no período · clique no cabeçalho para ordenar`;
  $("#tab").innerHTML = `<thead><tr>${COLS.map(c=>`<th tabindex="0" data-k="${c[0]}"${c[0]===k ? ` aria-sort="${d>0 ? "ascending" : "descending"}"` : ""}>${c[1]}${c[0]===k?(d>0?" ▲":" ▼"):""}</th>`).join("")}</tr></thead><tbody>${ord.map(c=>`<tr>${COLS.map(cc=>{
    const v = cc[2](c); let t = v==null ? "—" : cc[3] ? cc[3](v) : esc(v);
    if (cc[0]==="bat") t = `<span class="dot" style="background:var(${COR_BAT[v]||"--s-ts12"})"></span>${esc(v)}`;
    if (cc[0]==="vol" && c.estimado) t += ` <span class="tag warn" title="Volume ainda não lançado: estimado pela última carga (${fN(c.vol)} m³)">estimado</span>`;
    if (cc[0]==="status") t = `<span class="tag">${v}</span>` + (c.avisos.length ? ` <span class="tag warn" title="${esc(c.avisos.join("\n"))}">⚠ conferir</span>` : "");
    if (cc[0]==="n") t = `${v}<button class="btn btnEd" data-ed="${v}" title="Editar o ciclo ${v}" aria-label="Editar o ciclo ${v}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5z"/></svg></button>`;
    return `<td>${t}</td>`;}).join("")}</tr>`).join("")}</tbody>`;
  $("#tab").querySelectorAll("[data-ed]").forEach(b => b.onclick = () => abrirCiclo(+b.dataset.ed));
  $("#tab").querySelectorAll("th").forEach(th => th.onclick = () => { const kk = th.dataset.k; S.sort = {k:kk, d: S.sort.k===kk ? -S.sort.d : 1}; renderTabela(filtrados()); });
}
if (EDICAO) $("#btnCsv").onclick = () => {
  const cs = filtrados(), sep = ";";
  const linhas = [COLS.map(c=>c[1]).join(sep), ...cs.map(c => COLS.map(cc => { const v = cc[2](c); return v==null ? "" : cc[3] && cc[0]!=="vol" ? cc[3](v) : typeof v === "number" ? String(v).replace(".",",") : `"${String(v).replace(/"/g,'""')}"`; }).join(sep))];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + linhas.join("\r\n")], {type:"text/csv"}));
  a.download = `ciclos_dragagem_${fIso(S.de)}_a_${fIso(S.ate)}.csv`; a.click();
};

/* ============ Edição pontual de um ciclo (com login) ============
   Lança um ciclo novo ou corrige um existente a partir do RDO e grava só aquele documento no Firebase
   (controles/dragagem/ciclos/{0089}, fonte "manual"). */
const CAMPOS_CIC = ["numero","batelao","rdo","quadrantes","bacia","cota","cotas","inicio_carga","fim_carga","saida","despejo","retorno","volume","obs_rdo"];
const HORAS_CIC = [["inicio_carga","Início do carregamento"],["fim_carga","Fim do carregamento"],["saida","Saída para despejo"],["despejo","Despejo"],["retorno","Retorno"]];
const NOME_CIC = {numero:"Ciclo", batelao:"Batelão", rdo:"RDO", quadrantes:"Quadrantes", bacia:"Bacia", cota:"Cota", cotas:"Cota por quadrante", volume:"Volume", obs_rdo:"Observações",
  ...Object.fromEntries(HORAS_CIC)};
const sIso = s => s == null ? null : window.FB.minIso(Math.round(s * 1440));          // serial (dias) -> "AAAA-MM-DDTHH:MM"
const isoS = v => v ? window.FB.isoMin(v) / 1440 : null;
let CIC = null;                                    // {novo, antes (documento original), visto}

function docDoCiclo(c){
  return {numero:c.n, batelao:c.bat || null, rdo:c.orig?.rdo ?? null, quadrantes:c.quadTxt || null, bacia:c.bacia || null, cota:c.cota, cotas:c.orig?.cotas ?? null,
    inicio_carga:sIso(c.t.ini), fim_carga:sIso(c.t.fim), saida:sIso(c.t.sai), despejo:sIso(c.t.des), retorno:sIso(c.t.ret),
    volume:c.estimado ? null : c.vol, obs_rdo:c.orig?.obs ?? null};
}
function baciaDosQuadrantes(txt){
  const bl = new Set(lerQuadrantes(txt).lista.map(baciaQ).filter(Boolean));
  return bl.size === 2 ? "NORTE/SUL" : bl.size === 1 ? [...bl][0] : null;
}
function abrirCiclo(n){
  if (!window.FB?.salvarCiclo) { $("#cicRes").innerHTML = `<span class="erro">Dados indisponíveis ou página antiga em cache.</span> Recarregue com Ctrl+Shift+R.`; return; }
  const cs = S.dados.ciclos, c = n != null ? cs.find(x => x.n === n) : null;
  let d;
  if (c) d = docDoCiclo(c);
  else {                                           // novo: próximo número, o outro batelão, mesmo local do último ciclo
    const ult = [...cs].sort((a,b) => b.n - a.n)[0], bats = [...new Set(cs.map(x => x.bat))].sort();
    const outro = ult && bats.length === 2 ? bats.find(b => b !== ult.bat) : ult?.bat;
    d = {numero:(ult?.n || 0) + 1, batelao:outro || "", bacia:ult?.bacia || "NORTE", cota:ult?.cota ?? null};
  }
  CIC = {novo: !c, antes: c ? d : null, visto: {novo: !c, em: c?.orig?.em}};
  const f = $("#fCiclo");
  CAMPOS_CIC.forEach(k => { f.elements[k].value = d[k] ?? ""; });
  f.elements.numero.readOnly = !!c; $("#btnCicExcluir").hidden = !c;
  f.elements.bacia.value = baciaDosQuadrantes(d.quadrantes) ?? (c ? d.bacia ?? "" : "");
  $("#dlCota").innerHTML = [...new Set(cs.map(x => x.cota).filter(v => v != null))].map(v => `<option value="${v}">`).join("");
  $("#dlgTit").textContent = c ? `Editar ciclo ${c.n}` : "Novo ciclo";
  pedirCotas(); validarCiclo(); $("#dlgCiclo").showModal();
  (c ? f.elements.quadrantes : f.elements.inicio_carga).focus();
}
function lerFormCiclo(){
  const f = $("#fCiclo").elements, txt = k => f[k].value.trim() || null, num = k => f[k].value === "" ? null : +f[k].value;
  const qt = txt("quadrantes"), ql = lerQuadrantes(qt);
  const d = {numero:num("numero"), batelao:(txt("batelao") || "").toUpperCase().replace(/\s+/g,"") || null, rdo:txt("rdo"),
    quadrantes: qt && !ql.erros.length ? ql.lista.join("/") : qt,
    bacia: baciaDosQuadrantes(qt) ?? CIC?.antes?.bacia ?? null, cota:num("cota"), volume:num("volume"), obs_rdo:txt("obs_rdo")};
  d.cotas = null;
  if (platosMisturados(ql.lista)) {
    const cq = lerCotas(f.cotas.value), v = ql.lista.map(q => cq[q]).filter(x => x != null);
    d.cotas = cotasTxt(cq, ql.lista) || null; d.cota = v.length ? Math.min(...v) : null;
  }
  HORAS_CIC.forEach(([k]) => d[k] = f[k].value || null);
  return d;
}
/** quadrantes em platôs de cotas diferentes: troca o campo Cota por um campo para cada quadrante */
function pedirCotas(){
  const f = $("#fCiclo").elements, lista = lerQuadrantes(f.quadrantes.value).lista, mist = platosMisturados(lista), box = $("#cicCotas");
  box.hidden = !mist; f.cota.closest("label").hidden = mist;
  if (!mist) return;
  const cq = lerCotas(f.cotas.value);
  $("#cicCotasQ").innerHTML = lista.map(q => { const p = platoDe(q);
    return `<label>${esc(q)} <input type="number" step="0.5" data-cq="${esc(q)}" value="${cq[q] ?? ""}" list="dlCota"><span class="dica">${p == null ? "fora do mapa" : `platô ${p} m`}</span></label>`; }).join("");
}
/** volume da última carga lançada antes do ciclo n */
const volTipico = n => S.dados.ciclos.filter(c => c.n < n && c.vol != null && !c.estimado).sort((a,b) => b.n - a.n)[0]?.vol ?? VOL_CARGA;
const PLATO = {sul: -12, norte: -12, sul5: -10, norte10: -10};   // cota de projeto de cada área do mapa (plano RA2-B); a sul5 já foi -8 e -5
const platoDe = q => PLATO[window.MAPA_BASE?.malha?.[q]?.bloco];
const platosMisturados = lista => new Set(lista.map(platoDe).filter(p => p != null)).size > 1;
/** "N46: -12 / B11: -10" <-> {N46: -12, B11: -10}; pedaço não reconhecido é ignorado (a importação confere) */
function lerCotas(txt){
  const o = {};
  for (const p of String(txt ?? "").split("/")) {
    const m = p.match(/^\s*([A-Za-z0-9]+)\s*:\s*(-?\d+(?:[.,]\d+)?)\s*m?\s*$/), q = m && lerQuadrantes(m[1]).lista[0];
    if (q) o[q] = +m[2].replace(",", ".");
  }
  return o;
}
const cotasTxt = (o, lista = Object.keys(o)) => lista.filter(q => o[q] != null).map(q => `${q}: ${String(o[q]).replace(".", ",")}`).join(" / ");
/** o que não pode ser verdade num ciclo, venha do formulário ou da planilha: {erros, avisos}
    outros = ciclos já lançados [{n, bat, ini, ret}], para conferir a sequência do batelão */
function conferirCiclo(d, outros = S.dados.ciclos.map(c => ({n:c.n, bat:c.bat, ini:c.t.ini, ret:c.t.ret}))){
  const erros = [], avisos = [], agora = Date.now() / 864e5 + 25569;
  if (!d.batelao) erros.push("informe o batelão");
  if (!d.inicio_carga) erros.push("informe o início do carregamento");
  let ant = null;                                  // sequência: cada horário depois do anterior, sem pular nenhum
  HORAS_CIC.forEach(([k, nome], i) => {
    const v = isoS(d[k]);
    if (v == null) return;
    if (v > agora + 1) erros.push(`${nome} (${fData(v)}) está no futuro`);
    else if (v < S.min - 60) erros.push(`${nome} (${fData(v)}) é anterior ao início da dragagem`);
    const falta = HORAS_CIC.slice(0, i).filter(([kk]) => !d[kk]).map(([,n]) => n.toLowerCase());
    if (falta.length) erros.push(`${nome} preenchido sem ${falta.join(", ")}`);
    if (ant && v < ant.v) erros.push(`${nome} (${fDH(v)}) antes de ${ant.nome.toLowerCase()} (${fDH(ant.v)})`);
    else if (ant && (v - ant.v) * 24 > 36) avisos.push(`${fN((v - ant.v) * 24, 1)} h entre ${ant.nome.toLowerCase()} e ${nome.toLowerCase()} — confira a data`);
    ant = {v, nome};
  });
  const cq = lerCotas(d.cotas);
  new Set([d.cota, ...Object.values(cq)]).forEach(v => { if (v != null && !(v < 0 && v > -30)) erros.push(`cota ${fN(v, 2)} impossível (use negativa, ex.: -12)`); });
  if (d.volume != null && !(d.volume > 0)) erros.push("o volume tem de ser maior que zero");
  else if (d.volume > 1.5 * volTipico(d.numero)) avisos.push(`volume de ${fN(d.volume)} m³, bem acima da carga anterior (${fN(volTipico(d.numero))} m³)`);
  const difere = lerQuadrantes(d.quadrantes).lista.map(q => [q, cq[q] ?? d.cota, platoDe(q)]).filter(([,v,p]) => v != null && p != null && p !== v);
  if (difere.length) avisos.push(`cota diferente da do platô: ${difere.map(([q,v,p]) => `${q} é do platô ${p} e está com ${fN(v, v % 1 ? 1 : 0)}`).join(", ")}`);
  if (d.batelao && !S.dados.ciclos.some(c => c.n !== d.numero && c.bat === d.batelao)) avisos.push(`o batelão ${d.batelao} não aparece em nenhum outro ciclo — confira o nome`);
  // o mesmo batelão não pode começar a carregar antes de voltar do ciclo anterior dele
  const ini = isoS(d.inicio_carga), ret = isoS(d.retorno), meus = outros.filter(c => c.bat === d.batelao).sort((a,b) => a.n - b.n);
  const prev = meus.filter(c => c.n < d.numero).pop(), prox = meus.find(c => c.n > d.numero);
  if (prev?.ret != null && ini != null && ini < prev.ret) avisos.push(`o ${d.batelao} só voltou do ciclo ${prev.n} em ${fDH(prev.ret)}`);
  if (prox?.ini != null && ret != null && prox.ini < ret) avisos.push(`o ${d.batelao} já tinha começado o ciclo ${prox.n} em ${fDH(prox.ini)}`);
  return {erros, avisos};
}
const proximoCiclo = () => Math.max(0, ...S.dados.ciclos.map(c => c.n)) + 1;
function validarCiclo(){
  const d = lerFormCiclo(), {erros, avisos} = conferirCiclo(d);
  if (!(Number.isInteger(d.numero) && d.numero > 0)) erros.push("número do ciclo inválido");
  else if (CIC?.novo && S.dados.ciclos.some(c => c.n === d.numero)) erros.push(`o ciclo ${d.numero} já existe — use o ✎ dele na tabela`);
  else if (CIC?.novo && d.numero !== proximoCiclo()) avisos.push(`número fora da sequência: o próximo ciclo é o ${proximoCiclo()}`);
  const q = lerQuadrantes(d.quadrantes);
  if (platosMisturados(q.lista)) { const cq = lerCotas(d.cotas), sem = q.lista.filter(x => cq[x] == null);
    if (sem.length) erros.push(`quadrantes em platôs de cotas diferentes: informe a cota de ${sem.join(", ")}`); }
  if (!d.quadrantes) avisos.push("sem quadrante: o ciclo não aparece no mapa nem entra no filtro de bacia");
  if (q.erros.length) avisos.push(`quadrante não reconhecido: ${q.erros.join(", ")}`);
  const fora = q.lista.filter(x => window.MAPA_BASE?.malha && !window.MAPA_BASE.malha[x]);
  if (fora.length) avisos.push(`quadrante fora da malha do mapa: ${fora.join(", ")}`);
  $("#cicQuadAviso").textContent = q.erros.length || fora.length ? "Confira: " + [...q.erros, ...fora].join(", ") : "";
  if (d.despejo && d.volume == null) avisos.push(`despejado sem volume: o painel estima ${fN(volTipico(d.numero))} m³, como na carga anterior`);
  if (d.volume != null && !d.despejo) avisos.push("volume lançado antes do despejo");
  $("#cicVal").innerHTML = (erros.length ? `<span class="erro">Corrija antes de salvar:</span><ul>${erros.map(e => `<li>${esc(e)}</li>`).join("")}</ul>` : "")
    + (avisos.length ? `<span class="tag warn">confira</span><ul>${avisos.map(e => `<li>${esc(e)}</li>`).join("")}</ul>` : "");
  $("#btnCicSalvar").disabled = erros.length > 0;
  return {d, erros};
}
async function recarregarDoFirebase(){
  const d = await window.FB.lerDragagem({completo: true});
  window.FB.aplicarNoPainel(d, true);
  Object.assign(window.FB, {principal: d.principal, origem: "firebase", erro: null});
  redesenharComDadosNovos();
}
async function salvarCiclo(){
  const {d, erros} = validarCiclo(); if (erros.length) return;
  if (CIC.novo && d.numero !== proximoCiclo() && !confirm(`O próximo ciclo é o ${proximoCiclo()}, e você digitou ${d.numero}.\n\nSalvar como ciclo ${d.numero} mesmo assim?`)) return;
  const doc = {...d, volume_ajustado: null};
  const alterados = CIC.antes ? CAMPOS_CIC.filter(k => String(CIC.antes[k] ?? "") !== String(doc[k] ?? "")).map(k => NOME_CIC[k]) : ["novo ciclo"];
  if (!alterados.length) { $("#dlgCiclo").close(); $("#cicRes").textContent = `Ciclo ${d.numero}: nada mudou.`; return; }
  const b = $("#btnCicSalvar"); b.disabled = true; b.textContent = "Salvando…";
  try {
    await window.FB.salvarCiclo(doc, alterados, CIC.visto);
    $("#dlgCiclo").close();
    await recarregarDoFirebase();
    $("#cicRes").innerHTML = `<span class="ok">Ciclo ${d.numero} salvo</span> (${alterados.map(esc).join(", ")}).`;
  } catch (e) {
    console.error(e);
    $("#cicVal").innerHTML = `<span class="erro">Erro ao salvar:</span> ${esc(e.message || e)}` + (/permission/i.test(e.message) ? " — confira as regras do Firestore." : "");
  } finally { b.disabled = false; b.textContent = "Salvar"; }
}
async function excluirCiclo(){
  const n = CIC.antes.numero;
  if (!confirm(`Excluir o ciclo ${n} (${CIC.antes.batelao || "sem batelão"}, ${fDH(isoS(CIC.antes.inicio_carga))})?\n\nO volume dele sai do avanço. Não há botão para desfazer: os dados ficam só no histórico do banco.`)) return;
  const b = $("#btnCicExcluir"); b.disabled = true; b.textContent = "Excluindo…";
  try {
    await window.FB.excluirCiclo(n, CIC.visto);
    $("#dlgCiclo").close();
    await recarregarDoFirebase();
    $("#cicRes").innerHTML = `<span class="ok">Ciclo ${n} excluído.</span>`;
  } catch (e) { console.error(e); $("#cicVal").innerHTML = `<span class="erro">Não excluído:</span> ${esc(e.message || e)}`; }
  finally { b.disabled = false; b.textContent = "Excluir ciclo"; }
}
if (EDICAO) {
  $("#btnCicNovo").onclick = () => abrirCiclo(null);
  $("#btnCicExcluir").onclick = excluirCiclo;
  const f = $("#fCiclo");
  f.addEventListener("input", e => {
    if (e.target.name === "quadrantes") { f.elements.bacia.value = baciaDosQuadrantes(e.target.value) ?? (CIC?.antes?.bacia || ""); pedirCotas(); }
    if (e.target.dataset.cq) {                     // guarda no campo escondido, para não perder ao mexer nos quadrantes
      const o = lerCotas(f.elements.cotas.value); o[e.target.dataset.cq] = e.target.value === "" ? null : +e.target.value; f.elements.cotas.value = cotasTxt(o);
    }
    if (e.target.name === "despejo" && e.target.value && f.elements.volume.value === "") f.elements.volume.value = volTipico(+f.elements.numero.value || Infinity);
    validarCiclo();
  });
  f.addEventListener("submit", e => { if (e.submitter?.value === "salvar") { e.preventDefault(); salvarCiclo(); } });
}

/* ============ Eventos ============ */
function seg(id, prop, cb){ $(id).querySelectorAll("button").forEach(b => b.onclick = () => {
  $(id).querySelectorAll("button").forEach(x=>x.classList.toggle("on", x===b)); S[prop] = b.dataset.v; (cb||render)(); }); }
seg("#fGrupo","grupo"); seg("#fVol","vol");
seg("#mMetrica","mMet", ()=>renderMapa());
if (VER_CRON) $("#sAtiv").addEventListener("change", () => renderCronograma());
if (VER_CRON) $("#slF").oninput = e => { pararFases(); FS.dia = FS.d0 + (+e.target.value); renderFases(); };
let timerF = null;
function pararFases(){ if (timerF) { clearInterval(timerF); timerF = null; $("#playF").textContent = "▶ Simular"; } }
if (VER_CRON) $("#playF").onclick = () => {
  if (timerF) return pararFases();
  if (FS.dia >= FS.d1 || FS.dia >= Math.min(S.ate, S.max)) FS.dia = FS.d0;   // parado no fim ou no "hoje": recomeça do início
  $("#playF").textContent = "❚❚ Pausar";
  timerF = setInterval(() => { FS.dia++; renderFases(); if (FS.dia >= FS.d1) pararFases(); }, 160);
}; seg("#mEscopo","mEsc", ()=>{renderMapa(); renderDetalhe();});
const TELAS = {painel:"#telaPainel", cronograma:"#telaCron", dados:"#telaDados", atualizar:"#telaAtualizar"};
function abrirTela(t){
  if (!VER_CRON) return;                    // leitura: só o Painel
  if (t === "cron") t = "cronograma";
  const rel = t === "relatorio";                       // #relatorio: folha do modo relatório (painel/relatorio.js) sobre o Painel
  if (!TELAS[t] || !$(TELAS[t])) t = "painel";          // aba que o usuário não tem: volta ao Painel
  $("#abas").querySelectorAll("button").forEach(b => b.setAttribute("aria-current", b.classList.toggle("on", (b.dataset.t === "cron" ? "cronograma" : b.dataset.t) === t) ? "page" : "false"));
  Object.entries(TELAS).forEach(([k, sel]) => { const el = $(sel); if (el) el.hidden = k !== t; });
  const ab = $("#abas"), on = ab.querySelector(".on");          // aba escolhida visível quando as abas rolam
  const ro = on?.getBoundingClientRect(), ra = ab.getBoundingClientRect();
  if (ro && (ro.left < ra.left || ro.right > ra.right)) ab.scrollBy({left: ro.left - ra.left - (ra.width - ro.width) / 2, behavior: "smooth"});
  if (!rel && location.hash.slice(1) !== (t === "painel" ? "" : t)) history.replaceState(null, "", t === "painel" ? location.pathname : "#" + t);
  render();   // desenha a aba que acabou de abrir
}
if (VER_CRON) $("#abas").querySelectorAll("button").forEach(b => b.onclick = () => { abrirTela(b.dataset.t); window.scrollTo({top:0}); });
window.addEventListener("hashchange", () => abrirTela(location.hash.slice(1)));
abrirTela(location.hash.slice(1));
$("#filtrosBtn").onclick = () => { const ab = $("#filtros").classList.toggle("aberto"); $("#filtrosBtn").setAttribute("aria-expanded", ab); };
/** data digitada no filtro; se ela passar da outra ponta, a outra vai para o limite dos dados e um aviso diz isso */
function mudarPeriodo(ponta, v){
  if (!/^20\d\d-/.test(v)) return;                   // ano ainda pela metade ("0202-…")
  S[ponta] = iso2s(v);
  if (S.de > S.ate) {
    if (ponta === "de") S.ate = Math.max(S.max, S.de); else S.de = Math.min(S.min, S.ate);
    S.avisoPer = ponta === "de" ? `"Até" mudou para ${fData(S.ate)}, porque estava antes de "De".` : `"De" mudou para ${fData(S.de)}, porque estava depois de "Até".`;
  }
  S.replay = null; render();
}
$("#fDe").onchange = e => mudarPeriodo("de", e.target.value);
$("#fAte").onchange = e => mudarPeriodo("ate", e.target.value);
$("#fBacia").onchange = e => { S.bacia = e.target.value; render(); };
$("#fBatelao").onchange = e => { S.bat = e.target.value; render(); };
$("#fCota").onchange = e => { S.cota = e.target.value; render(); };
$("#fRef").onchange = e => { S.ref = e.target.value; render(); };
document.querySelectorAll(".presets .btn").forEach(b => b.onclick = () => {
  const p = b.dataset.p, fimDados = S.max;
  if (p === "tudo") { S.de = S.min; S.ate = S.max; }
  else if (p === "mes" || p === "mesant") { const x = s2d(fimDados); const m = x.getUTCMonth() + (p === "mes" ? 1 : 0);
    S.de = d2s(x.getUTCFullYear(), m, 1); S.ate = Math.min(d2s(x.getUTCFullYear(), m+1, 1) - 1, S.max); if (S.de < S.min) S.de = S.min; }
  else { S.ate = fimDados; S.de = Math.max(S.min, fimDados - (+p) + 1); }
  S.replay = null; render();
});
$("#slider").oninput = e => { S.replay = +e.target.value; $("#sliderLbl").textContent = "Até " + fData(S.de + S.replay); renderMapa(); };
let timer = null;
$("#play").onclick = () => {
  if (timer) { clearInterval(timer); timer = null; $("#play").textContent = "▶ Reproduzir"; return; }
  const sl = $("#slider"); if (+sl.value >= +sl.max) sl.value = 0;
  $("#play").textContent = "❚❚ Pausar";
  timer = setInterval(() => { S.replay = +sl.value; $("#sliderLbl").textContent = "Até " + fData(S.de + S.replay); renderMapa();
    if (+sl.value >= +sl.max) { clearInterval(timer); timer = null; $("#play").textContent = "▶ Reproduzir"; } else sl.value = +sl.value + 1; }, 450);
};
if (EDICAO) {
  $("#btnAtualizar").onclick = () => { abrirTela("atualizar"); window.scrollTo({top:0}); };
  $("#btnRecarregar").onclick = () => location.reload();
}
window.redesenharPainel = () => render();            // PDF do Painel (iniciar.js)
$("#btnTema").onclick = () => {
  const el = document.documentElement, escuro = el.dataset.theme ? el.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  el.dataset.theme = escuro ? "light" : "dark"; LS.set("dragagem.tema", el.dataset.theme); render();
};
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!document.documentElement.dataset.theme) render(); });

/* Dados novos (tempo real ou depois de salvar): redesenha mantendo período, filtros, aba e quadrante
   selecionado. Se o período ia até o último dia, continua indo até o novo último dia. */
function redesenharComDadosNovos(){
  const {de, ate, min, max} = S, ateNoFim = ate != null && ate >= max, deNoIni = de != null && de <= min;
  VOLUME_PROJETO = volumeProjeto(); FONTE_PREVISTO = fontePrevisto();
  if (CR !== (window.CRONOGRAMA || null)) { CR = cronAtual(); ZONA_DE = null; }
  // batimetrias: relê a lista publicada, a menos que haja alteração ainda não salva nesta tela
  if (BAT && (BAT_SALVA == null ? !BAT.length || BAT.some(b => b.legado) : batJson(BAT) === BAT_SALVA)) { BAT = null; BAT_SALVA = null; }
  iniciarPadrao();
  if (de == null || !S.dados) return;
  S.de = deNoIni ? S.min : Math.max(de, S.min);
  S.ate = ateNoFim ? S.max : Math.max(Math.min(ate, S.max), S.de);
  render();
}
let avisoT = null;
window.aoAtualizarDados = () => {
  redesenharComDadosNovos();
  const f = $("#fonte"); if (!f) return;
  f.classList.add("novo"); f.dataset.aviso = "atualizado agora";
  clearTimeout(avisoT); avisoT = setTimeout(() => { f.classList.remove("novo"); delete f.dataset.aviso; }, 6000);
};
function iniciarPadrao(){
  const p = window.DRAGAGEM_PADRAO;
  if (!p) { $("#fonte").textContent = "Sem dados publicados" + (EDICAO ? " — use Atualizar dados" : ""); return; }
  S.replay = null; carregarLinhas(p.linhas, window.FONTE_DADOS || `${p.meta.arquivo} · gerado em ${p.meta.modificado}`, EDICAO ? p.meta : null);
}
(function(){
  const t = LS.get("dragagem.tema"); if (t) document.documentElement.dataset.theme = t;
  LS.del("dragagem.linhas");                // planilha avulsa da versão antiga (não é mais usada)
  iniciarPadrao();
})();
