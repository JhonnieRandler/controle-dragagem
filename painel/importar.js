"use strict";
/* Aba "Atualizar dados" (só secret.html): lê as planilhas no navegador, mostra a prévia no painel e
   publica no Firebase (window.FB, de firebase/dragagem.js).
   - Ciclos: mesma regra do consolidar_dados.py — o AFERIDO (apontador, conferido com os RDOs) prevalece;
     a PRODUÇÃO só preenche lacunas; o Controle de Dragagem traz a batimetria (fator de ajuste).
   - Cronograma: mesma regra do gerar_cronograma.py — extrato do P6 + memória de avanço (aba "Dragagem"),
     com a apropriação por quadrante (critério de 02/12/2026). */

const IMP = { ciclos: null, cron: null, arquivosCiclos: [] };

/* ---------- utilidades de planilha ---------- */
async function abrirXlsx(input) {
  const f = input.files[0];
  if (!f) return null;
  return { nome: f.name, wb: XLSX.read(await f.arrayBuffer(), { type: "array" }) };
}
/** linhas da aba com índice = linha do Excel - 1 e coluna = coluna do Excel - 1 (a partir de A1) */
function linhasDe(ws) {
  if (!ws || !ws["!ref"]) return [];
  const r = XLSX.utils.decode_range(ws["!ref"]); r.s = { r: 0, c: 0 }; ws["!ref"] = XLSX.utils.encode_range(r);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
}
const comentario = (ws, r, c) => { const cel = ws[XLSX.utils.encode_cell({ r, c })]; return cel && cel.c && cel.c.length ? cel.c.map((x) => x.t || "").join("\n").trim() : null; };
const txtValor = (v) => (typeof v === "number" && v > 30000 ? `${fIso(Math.floor(v))} ${fHora(v)}:00` : v == null ? null : String(v));

/* ---------- ciclos (porte do consolidar_dados.py) ---------- */
const CAMPOS = ["bacia", "quad", "cota", "bat", "ini", "fim", "sai", "des", "ret", "vol"];
const CAMPOS_DH = new Set(["ini", "fim", "sai", "des", "ret"]);
const NOMES = { bacia: "Bacia", quad: "Quadrantes", cota: "Cota", bat: "Batelão", ini: "Início carga", fim: "Fim carga", sai: "Saída", des: "Despejo", ret: "Retorno", vol: "Volume" };
const hora = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Math.round((v % 1) * 1440) % 1440;
  const m = String(v).match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null;
};
const dataS = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v > 30000 ? Math.floor(v) : null;
  const m = String(v).match(/(\d{1,2})\/+(\d{1,2})\/+(\d{4})/); return m ? d2s(+m[3], +m[2], +m[1]) : null;
};
const dth = (d, h) => (d == null || h == null ? null : d * 1440 + h);           // minutos desde o serial 0
const fmtDH = (m) => `${fDataC(Math.floor(m / 1440))} ${fHora((m % 1440) / 1440)}`;
function normQuad(q) {
  if (q == null) return null;
  return String(q).trim().split(/[\/;,\-–]/).filter((p) => p.trim()).map((p) => p.trim().toUpperCase().replace(/ /g, ""))
    .map((p) => { const m = p.match(/^([A-Z])(\d{1,2})$/); return m && !(m[1] === "N" && +m[2] >= 1 && +m[2] <= 65) ? m[2] + m[1] : p; }).join("/");   // N1-N65 (malha N: platô -12 Norte e área nova da R03) não inverte
}
const quadOk = (q) => !!q && q.split("/").every((p) => /^(\d{1,2}[A-Z]|N\d{1,2})$/.test(p));

function lerCiclos(wb) {
  const ws = wb.Sheets["DRAGAGEM"];
  if (!ws) throw new Error('aba "DRAGAGEM" não encontrada');
  const L = linhasDe(ws), cic = {};
  for (let r = 5; r < L.length; r++) {
    const row = L[r] || [], g = (c) => row[c - 1] ?? null;
    const b = g(2);
    if (typeof g(6) !== "number" || typeof b !== "string" || /ciclos/i.test(b)) continue;
    const n = Math.trunc(g(6)), sai = dth(dataS(g(12)), hora(g(13)));
    let des = null;
    if (sai != null && hora(g(14)) != null) { des = Math.floor(sai / 1440) * 1440 + hora(g(14)); if (des < sai) des += 1440; }
    const coment = []; for (let c = 2; c <= 19; c++) { const t = comentario(ws, r, c - 1); if (t) coment.push(t); }
    const bat = String(g(5) ?? "").trim().toUpperCase();
    cic[n] = {
      bacia: b.trim().toUpperCase().replace(/\s*\/\s*/g, "/"), quad: normQuad(g(3)), quad_txt: g(3) == null ? null : String(g(3)),
      cota: g(4), bat: bat || null, ini: dth(dataS(g(7)), hora(g(8))), fim: dth(dataS(g(9)), hora(g(10))), sai, des,
      ret: dth(dataS(g(15)), hora(g(16))), vol: typeof g(19) === "number" ? g(19) : null, coment,
    };
  }
  return cic;
}
function lerObsRdo(wb) {
  const ws = wb.Sheets["RDO CONSOLIDADO"], obs = {};
  if (!ws) return obs;
  linhasDe(ws).slice(2).forEach((r) => { if (r && typeof r[0] === "number") obs[Math.trunc(r[0])] = { rdo: txtValor(r[1]), obs: txtValor(r[13] ?? null) }; });
  return obs;
}
function lerCfg(wb) {
  const cfg = { batimetria: null, acumulado: null, rotulos: ["Resultado Batimetria:", "Acumulado:"] };
  if (!wb) return cfg;
  linhasDe(wb.Sheets[wb.SheetNames[0]]).slice(0, 8).forEach((row) => (row || []).slice(0, -1).forEach((v, i) => {
    if (typeof v !== "string") return;
    if (v.toLowerCase().includes("batimetria")) { cfg.batimetria = row[i + 1]; cfg.rotulos[0] = v; }
    if (v.toLowerCase().startsWith("acumulado")) { cfg.acumulado = row[i + 1]; cfg.rotulos[1] = v; }
  }));
  return cfg;
}
const igual = (k, a, b) => (CAMPOS_DH.has(k) ? Math.abs(a - b) < 1 : a === b);
const fmtV = (k, v) => (CAMPOS_DH.has(k) ? fmtDH(v) : v);

function consolidar(af, pr, ctl) {
  const A = lerCiclos(af.wb), P = lerCiclos(pr.wb), obs = lerObsRdo(af.wb);
  let cfg = lerCfg(ctl && ctl.wb);
  if (!(cfg.batimetria && cfg.acumulado) && S.dados?.cfg?.batimetria) {          // sem controle: mantém o publicado
    const c = S.dados.cfg;
    cfg = { batimetria: c.batimetria, acumulado: c.acumulado, rotulos: [c.batRot ? c.batRot + ":" : "Resultado Batimetria:", c.acuRot ? c.acuRot + ":" : "Acumulado:"] };
  }
  const fator = cfg.batimetria && cfg.acumulado ? cfg.batimetria / cfg.acumulado : null;
  const linhas = Array.from({ length: 5 }, () => Array(28).fill(null));
  linhas[1][1] = "CICLO DA DRAGAGEM - CONSOLIDADO (aferido + produção)";
  if (fator) { linhas[1][26] = cfg.rotulos[0]; linhas[1][27] = cfg.batimetria; linhas[2][26] = cfg.rotulos[1]; linhas[2][27] = cfg.acumulado; linhas[3][26] = "Fator de ajuste:"; linhas[3][27] = fator; }
  ["BACIA", "QUADRANTE", "ELEV.", "NOME", "NÚMERO", "DATA", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO", "DATA", "HORÁRIO", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO", "TEMPO", "(M3)", "(M3)"].forEach((t, i) => (linhas[4][i + 1] = t));
  const metaC = {}, difs = [];
  const nums = [...new Set([...Object.keys(A), ...Object.keys(P)].map(Number))].sort((a, b) => a - b);
  for (const n of nums) {
    const ca = A[n], cp = P[n], m = {}, origem = {};
    for (const k of CAMPOS) {
      const va = ca ? ca[k] : null, vp = cp ? cp[k] : null;
      if (k === "quad" && va && !quadOk(va) && quadOk(vp)) { m[k] = vp; origem[k] = "producao"; }   // aferido ilegível
      else if (va != null) { m[k] = va; origem[k] = "aferido"; }
      else if (vp != null) { m[k] = vp; origem[k] = "producao"; }
      else { m[k] = null; origem[k] = null; }
      if (ca && cp && va != null && vp != null && !igual(k, va, vp)) {
        const d = { ciclo: n, campo: NOMES[k], producao: fmtV(k, vp), aferido: fmtV(k, va) };
        if (CAMPOS_DH.has(k)) d.min = Math.round(vp - va);
        difs.push(d);
      }
    }
    const usados = new Set(Object.values(origem).filter(Boolean));
    const fonte = usados.size === 1 && usados.has("aferido") ? "aferido" : usados.size === 1 && usados.has("producao") ? "producao" : "misto";
    const preenchidos = ca ? Object.entries(origem).filter(([, o]) => o === "producao").map(([k]) => NOMES[k]) : [];
    const notas = [];
    if (ca && ca.quad && !quadOk(ca.quad)) notas.push(`Quadrante no aferido: '${ca.quad_txt}' — usado o da produção (${m.quad})`);
    if (preenchidos.length) notas.push("Preenchido com a produção (não aferido): " + preenchidos.join(", "));
    if (!ca) notas.push("Ciclo posterior à aferição — dados só da produção");
    const o = obs[n] || {};
    metaC[n] = { fonte, rdo: o.rdo ?? null, obs: o.obs ?? null, notas, correcoes: ca ? ca.coment : [] };
    const dia = (x) => (x == null ? null : Math.floor(x / 1440)), fr = (x) => (x == null ? null : (x % 1440) / 1440);
    linhas.push([null, m.bacia, m.quad, m.cota, m.bat, n, dia(m.ini), fr(m.ini), dia(m.fim), fr(m.fim), null,
      dia(m.sai), fr(m.sai), fr(m.des), dia(m.ret), fr(m.ret), null, null, m.vol, m.vol && fator ? m.vol * fator : null]);
  }
  const agora = new Date();
  const meta = {
    arquivo: "Consolidado: aferido (apontador) + produção",
    fontes: { aferido: af.nome, producao: pr.nome, controle: ctl ? ctl.nome : null },
    modificado: agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", ""),
    gerado_ms: agora.getTime(), ciclos: metaC, divergencias: difs,
    aferidos_ate: Object.keys(A).length ? Math.max(...Object.keys(A).map(Number)) : null,
  };
  return { linhas, meta };
}

/* ---------- cronograma (porte do gerar_cronograma.py) ---------- */
// Critério de apropriação (02/12/2026): -14 Sul por colunas a partir da laje estaqueada; -08 = platô -5;
// -15 = malha Norte; -13 fora da malha. Se o cronograma publicado tiver outro critério, ele prevalece.
const ZONAS_PADRAO = {
  A1240: { rotulo: "-14 · Fase 01", bloco: "sul", letras: "GHI" },
  A1241: { rotulo: "-14 · Fase 02", bloco: "sul", letras: "DEF" },
  A1242: { rotulo: "-14 · Fase 03", bloco: "sul", letras: "ABC" },
  A1243: { rotulo: "-08", bloco: "sul5" },
  A1250: { rotulo: "-15 · Norte", bloco: "norte" },
  A1260: { rotulo: "-13 · Norte", bloco: null },
};
const EXTRAS = ["A1270", "A1280"];                                  // batimetrias (só datas)
function zonas() {
  const z = JSON.parse(JSON.stringify(ZONAS_PADRAO));
  (window.CRONOGRAMA?.atividades || []).filter((a) => a.tipo === "dragagem").forEach((a) => {
    z[a.id] = { rotulo: a.rotulo, bloco: a.bloco ?? null, ...(a.letras ? { letras: a.letras } : {}) };
  });
  return z;
}
function serialP6(v) {
  if (v == null || v === "") return [null, false];
  if (typeof v === "number") return [Math.floor(v), false];
  const m = String(v).match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(A)?/);
  return m ? [d2s(+m[3], +m[2], +m[1]), !!m[4]] : [null, false];
}
function aplicarMemoria(ativ, mem) {
  if (!mem) return;
  const ws = mem.wb.Sheets["Dragagem"];
  if (!ws) throw new Error('memória sem a aba "Dragagem"');
  linhasDe(ws).slice(2).forEach((r) => { if (r && ativ[r[1]]) Object.assign(ativ[r[1]], { vol: r[3], mem_acum: r[6], mem_pct: r[7], mem_ant: r[4] }); });
}
// Só a memória nova: datas e pesos vêm do cronograma em uso (P6 publicado pelo Painel Gerencial)
function comMemoria(cr, mem) {
  const atividades = cr.atividades.map((a) => ({ ...a })), ativ = Object.fromEntries(atividades.map((a) => [a.id, a]));
  aplicarMemoria(ativ, mem);
  const { p6Novo, ...resto } = cr;
  return { ...resto, memoria: mem.nome, atividades };
}
function lerCronograma(p6, mem) {
  const wb = p6.wb, ativa = wb.Workbook?.WBView?.[0]?.activeTab ?? 0;
  const L = linhasDe(wb.Sheets[wb.SheetNames[ativa]]), Z = zonas();
  const titulo = (L.slice(1, 4).find((r) => r && r[1]) || [])[1] || "";
  const md = String(titulo).match(/(\d{2})-(\d{2})-(\d{4})/);
  const ativ = {};
  for (const r of L) {
    if (!r || !(r[0] in Z || EXTRAS.includes(r[0]))) continue;
    const [bi] = serialP6(r[2]), [bf] = serialP6(r[3]), [ini, iniR] = serialP6(r[4]), [fim, fimR] = serialP6(r[5]);
    ativ[r[0]] = { id: r[0], nome: r[1], bl_ini: bi, bl_fim: bf, ini, ini_real: iniR, fim, fim_real: fimR, peso: r[6] || 0 };
  }
  if (!Object.keys(ativ).length) throw new Error("nenhuma atividade de dragagem (A1240…A1280) encontrada no extrato");
  aplicarMemoria(ativ, mem);
  const atividades = [
    ...Object.keys(Z).filter((k) => ativ[k]).map((k) => ({ ...ativ[k], ...Z[k], tipo: "dragagem" })),
    ...EXTRAS.filter((k) => ativ[k]).map((k) => ({ ...ativ[k], rotulo: "Batimetria", tipo: "batimetria" })),
  ];
  return { fonte: p6.nome, memoria: mem ? mem.nome : null, data_status: md ? d2s(+md[3], +md[2], +md[1]) : null, atividades };
}

/* ---------- interface ---------- */
const msg = (el, html, tipo = "") => { $(el).innerHTML = tipo ? `<span class="${tipo}">${html}</span>` : html; };
const fq = (t) => { const d = t && t.toDate ? t.toDate() : null; return d ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—"; };

function statusFirebase() {
  const p = FB.principal, pc = p?.ciclos, pr = p?.cronograma;
  const local = FB.origem !== "firebase";
  $("#fbStatus").innerHTML = (FB.erro ? `<span class="erro">Não foi possível ler o Firebase: ${esc(FB.erro.message)}</span><br>` : "")
    + (local ? `Os dados exibidos vêm dos <b>arquivos locais</b> (dados_dragagem.js / cronograma_dragagem.js). Use <b>Publicar</b> abaixo para gravá-los no Firebase.<br>` : "")
    + `Ciclos no Firebase: ${pc ? `<b>${pc.total}</b> · publicados em ${fq(pc.publicado_em)} · fontes: ${esc(Object.values(pc.fontes || {}).filter(Boolean).join(", "))}` : "nenhum"}<br>`
    + `Cronograma no Firebase: ${pr ? `status ${pr.data_status ? fData(FB.isoSerial(pr.data_status)) : "—"} · publicado em ${fq(pr.publicado_em)} · ${esc([pr.fonte, pr.memoria].filter(Boolean).join(" + "))}` : "nenhum"}`
    + (window.CRONOGRAMA?.p6Novo ? `<br><span class="ok">Em uso: P6 de ${fData(window.CRONOGRAMA.data_status)} publicado pelo Painel Gerencial (datas e pesos). Clique em <b>Publicar cronograma</b> para atualizar também a página pública.</span>` : "")
    + `<br><span class="sub">Banco: Cloud Firestore (default) · projeto otws-csd · caminho controles/dragagem</span>`;
  $("#btnPubCiclos").disabled = !(IMP.ciclos || (local && window.DRAGAGEM_PADRAO));
  // sem arquivo novo, publica o cronograma em uso se ainda não houver um, ou se o P6 do Painel Gerencial for mais novo
  $("#btnPubCron").disabled = !(IMP.cron || ((!pr || window.CRONOGRAMA?.p6Novo) && window.CRONOGRAMA));
}

function diferencas(novo) {
  const atual = window.DRAGAGEM_PADRAO ? FB.ciclosDeLinhas(window.DRAGAGEM_PADRAO.linhas, window.DRAGAGEM_PADRAO.meta) : [];
  const nv = FB.ciclosDeLinhas(novo.linhas, novo.meta), mA = new Map(atual.map((c) => [c.numero, c]));
  const chave = (c) => JSON.stringify([c.bacia, c.quadrantes, c.cota, c.batelao, c.inicio_carga, c.fim_carga, c.saida, c.despejo, c.retorno, c.volume]);
  let novos = 0, alterados = 0;
  nv.forEach((c) => { const a = mA.get(c.numero); if (!a) novos++; else if (chave(a) !== chave(c)) alterados++; });
  const removidos = atual.filter((c) => !nv.some((x) => x.numero === c.numero)).length;
  return { total: nv.length, novos, alterados, removidos };
}

/** ciclos lançados à mão no painel: a publicação da planilha não os sobrescreve */
async function avisoManuais() {
  try {
    const m = await FB.ciclosManuais();
    return m.size ? `<br><span class="tag warn">atenção</span> ${m.size} ciclo(s) lançado(s) no painel (${[...m.keys()].join(", ")}) serão mantidos como estão — a edição manual prevalece sobre a planilha.` : "";
  } catch (e) { return ""; }
}

$("#btnConsolidar").onclick = async () => {
  try {
    const [af, pr, ctl] = await Promise.all([abrirXlsx($("#arqAferido")), abrirXlsx($("#arqProducao")), abrirXlsx($("#arqControle"))]);
    if (!af || !pr) return msg("#resCiclos", "Escolha as planilhas do aferido e da produção.", "erro");
    const ds = consolidar(af, pr, ctl), d = diferencas(ds);
    IMP.ciclos = ds;
    const cont = { aferido: 0, misto: 0, producao: 0 }; Object.values(ds.meta.ciclos).forEach((v) => cont[v.fonte]++);
    S.replay = null; carregarLinhas(ds.linhas, `PRÉ-VISUALIZAÇÃO (não publicada) · ${af.nome} + ${pr.nome}`, ds.meta);
    msg("#resCiclos", `<span class="ok">${d.total} ciclos consolidados</span> (${cont.aferido} aferidos, ${cont.misto} mistos, ${cont.producao} só produção) · `
      + `${ds.meta.divergencias.length} divergências · em relação ao que está carregado: <b>${d.novos}</b> novos, <b>${d.alterados}</b> alterados, <b>${d.removidos}</b> removidos.`
      + `<br>O painel já mostra a prévia (abas Painel e Ciclos e aferição). Confira e clique em <b>Publicar ciclos</b>.`
      + await avisoManuais());
    statusFirebase();
  } catch (e) { console.error(e); msg("#resCiclos", "Erro ao ler as planilhas: " + esc(e.message), "erro"); }
};

$("#btnPubCiclos").onclick = async () => {
  const ds = IMP.ciclos || window.DRAGAGEM_PADRAO;
  if (!ds) return;
  const b = $("#btnPubCiclos"); b.disabled = true; msg("#resCiclos", "Publicando…");
  try {
    const r = await FB.publicarCiclos(ds);
    IMP.ciclos = null;
    await recarregarDoFirebase();          // relê do Firebase (inclui os ciclos lançados à mão, que foram mantidos)
    msg("#resCiclos", `Publicado: ${r.gravados} ciclos gravados${r.removidos ? `, ${r.removidos} removidos` : ""}`
      + (r.mantidos ? ` · ${r.mantidos} ciclo(s) lançado(s) no painel mantido(s)` : "") + ".", "ok");
  } catch (e) { console.error(e); msg("#resCiclos", "Falha ao publicar: " + esc(e.message) + (/permission/i.test(e.message) ? " — confira as regras do Firestore (firebase/firestore.rules)." : ""), "erro"); }
  statusFirebase();
};

$("#btnLerCron").onclick = async () => {
  try {
    const [p6, mem] = await Promise.all([abrirXlsx($("#arqP6")), abrirXlsx($("#arqMemoria"))]);
    if (!p6 && !(mem && window.CRONOGRAMA)) return msg("#resCron", "Escolha a memória de avanço (as datas e pesos vêm do P6 publicado pelo Painel Gerencial) ou um extrato do cronograma (P6).", "erro");
    const cr = p6 ? lerCronograma(p6, mem) : comMemoria(window.CRONOGRAMA, mem);
    IMP.cron = cr;
    const lin = cr.atividades.map((a) => `<tr><td><b>${esc(a.rotulo)}</b> <span class="sub">${a.id}</span></td><td>${a.vol != null ? fN(a.vol) : "—"}</td>`
      + `<td>${a.bl_ini != null ? `${fDataC(a.bl_ini)} – ${fDataC(a.bl_fim)}` : "—"}</td><td>${a.ini != null ? `${fDataC(a.ini)}${a.ini_real ? " A" : ""} – ${fDataC(a.fim)}${a.fim_real ? " A" : ""}` : "—"}</td>`
      + `<td>${a.mem_acum != null ? `${fN(a.mem_acum)} (${fN((a.mem_pct || 0) * 100, 0)}%)` : "—"}</td><td>${fN(a.peso)}</td></tr>`).join("");
    msg("#resCron", `<span class="ok">${cr.atividades.length} atividades</span> · status ${cr.data_status ? fData(cr.data_status) : "—"}${mem ? "" : " · <span class=\"erro\">sem memória: volumes previstos ficam vazios</span>"}
      <div style="overflow-x:auto;margin-top:6px"><table class="ciclos"><tr><th>Atividade</th><th>Previsto (m³)</th><th>Baseline</th><th>P6 atual</th><th>Memória</th><th>Peso (R$)</th></tr>${lin}</table></div>
      Depois de publicar, a página recarrega para aplicar o novo cronograma.`);
    statusFirebase();
  } catch (e) { console.error(e); msg("#resCron", "Erro ao ler o cronograma: " + esc(e.message), "erro"); }
};

$("#btnPubCron").onclick = async () => {
  const { p6Novo, ...cr } = IMP.cron || window.CRONOGRAMA || {};
  if (!cr.atividades) return;
  const b = $("#btnPubCron"); b.disabled = true; msg("#resCron", "Publicando…");
  try {
    const r = await FB.publicarCronograma(cr);
    msg("#resCron", `Publicado: ${r.gravados} atividades${r.removidos ? `, ${r.removidos} removidas` : ""}. Recarregando…`, "ok");
    if (IMP.cron) setTimeout(() => location.reload(), 1200);
    else { FB.principal = await FB.lerControle(FB.ID); statusFirebase(); }
  } catch (e) { console.error(e); msg("#resCron", "Falha ao publicar: " + esc(e.message) + (/permission/i.test(e.message) ? " — confira as regras do Firestore (firebase/firestore.rules)." : ""), "erro"); statusFirebase(); }
};

statusFirebase();
