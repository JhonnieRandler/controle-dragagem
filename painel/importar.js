"use strict";
/* Aba "Atualizar dados" (editores): lê as planilhas no navegador e publica no Firebase (window.FB, de firebase/dragagem.js).
   - Ciclos: planilha no formato do modelo (um ciclo por linha); cada ciclo novo ou alterado é gravado como no formulário.
   - Cronograma: datas, pesos e curvas vêm do P6 publicado pelo Painel Gerencial (cronograma comum); aqui só entra a
     memória de avanço (aba "Dragagem": volumes previstos e apropriação). Zonas: critério de 02/12/2026. */

const IMP = { ciclos: null, cron: null };

/* ---------- utilidades de planilha ---------- */
async function abrirXlsx(input) {
  const f = input.files[0];
  if (!f) return null;
  await carregarXLSX();
  return { nome: f.name, wb: XLSX.read(await f.arrayBuffer(), { type: "array" }) };
}
/** linhas da aba com índice = linha do Excel - 1 e coluna = coluna do Excel - 1 (a partir de A1) */
function linhasDe(ws) {
  if (!ws || !ws["!ref"]) return [];
  const r = XLSX.utils.decode_range(ws["!ref"]); r.s = { r: 0, c: 0 }; ws["!ref"] = XLSX.utils.encode_range(r);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
}

/* ---------- cronograma: memória de avanço sobre o cronograma em uso ---------- */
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
  return { ...resto, atividades };
}
/* ---------- interface ---------- */
const msg = (el, html, tipo = "") => { $(el).innerHTML = tipo ? `<span class="${tipo}">${html}</span>` : html; };
const fq = (t) => { const d = t && t.toDate ? t.toDate() : null; return d ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—"; };

function statusFirebase() {
  const p = FB.principal, pc = p?.ciclos, pr = p?.cronograma;
  $("#fbStatus").innerHTML = (FB.erro ? `<span class="erro">Não foi possível ler os dados publicados: ${esc(FB.erro.message)}</span><br>` : "")
    + `Ciclos publicados: ${pc ? `<b>${pc.total}</b> · última alteração em ${fq(pc.publicado_em)}` : "nenhum"}<br>`
    + `Cronograma: ${pr ? `status ${pr.data_status ? fData(FB.isoSerial(pr.data_status)) : "—"} · publicado em ${fq(pr.publicado_em)}` : "nenhum"}`
    + (window.CRONOGRAMA?.p6Novo ? `<br><span class="ok">Há um P6 mais novo (${fData(window.CRONOGRAMA.data_status)}) publicado pelo Painel Gerencial. Clique em <b>Publicar cronograma</b> para atualizar também a página pública.</span>` : "");
  $("#btnPubCiclos").disabled = !IMP.ciclos?.mudancas.length;
  // sem arquivo novo, publica o cronograma em uso se ainda não houver um, ou se o P6 do Painel Gerencial for mais novo
  $("#btnPubCron").disabled = !(IMP.cron || ((!pr || window.CRONOGRAMA?.p6Novo) && window.CRONOGRAMA));
}

/* ---------- ciclos: modelo para baixar e importação (um ciclo por linha) ---------- */
const COLS_IMP = [["numero", "Ciclo"], ["batelao", "Batelão"], ["rdo", "RDO"], ["quadrantes", "Quadrantes"], ["cota", "Cota (m)"],
  ["inicio_carga", "Início do carregamento"], ["fim_carga", "Fim do carregamento"], ["saida", "Saída para despejo"],
  ["despejo", "Despejo"], ["retorno", "Retorno"], ["volume", "Volume (m³)"], ["obs_rdo", "Observações"]];
const HORAS_IMP = new Set(HORAS_CIC.map(([k]) => k));
const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(.*?\)/g, "").trim();
const CHAVE_COL = Object.fromEntries(COLS_IMP.map(([k, n]) => [semAcento(n), k]));

// carimbo no modelo: a edição mais recente que ele contém (ms); ciclo editado depois disso é avisado na importação
const ROT_MODELO = "Controle interno do modelo (não mexer)";
$("#btnModelo").onclick = async () => {
  try { await carregarXLSX(); } catch (e) { return alert("É necessário internet para gerar a planilha."); }
  const ciclos = [...S.dados.ciclos].sort((a, b) => a.n - b.n).map(docDoCiclo);
  const ws = XLSX.utils.aoa_to_sheet([COLS_IMP.map(([, n]) => n),
    ...ciclos.map((d) => COLS_IMP.map(([k]) => (HORAS_IMP.has(k) ? isoS(d[k]) : d[k]) ?? null))]);
  // horários como data/hora do Excel (número de série), para editar e filtrar na planilha
  for (let r = 1; r <= ciclos.length; r++) COLS_IMP.forEach(([k], c) => {
    const cel = ws[XLSX.utils.encode_cell({ r, c })]; if (cel && HORAS_IMP.has(k)) cel.z = "dd/mm/yyyy hh:mm";
  });
  ws["!cols"] = COLS_IMP.map(([k]) => ({ wch: HORAS_IMP.has(k) ? 17 : k === "obs_rdo" ? 60 : 12 }));
  const ultima = Math.max(0, ...S.dados.ciclos.map((c) => c.orig?.em || 0));
  const ajuda = XLSX.utils.aoa_to_sheet([["Como preencher"], ["Um ciclo por linha. Não mude os títulos da primeira linha da aba Ciclos."],
    ["Datas e horas no formato dd/mm/aaaa hh:mm."], ["Quadrantes separados por \"/\" (ex.: 12A/15C ou N26)."],
    ["Ciclo novo: Ciclo, Batelão e Início do carregamento são obrigatórios."],
    ["Ciclo existente: só mudam os campos preenchidos que forem diferentes; célula vazia não apaga nada."],
    [], [ROT_MODELO, ultima]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Ciclos"); XLSX.utils.book_append_sheet(wb, ajuda, "Como preencher");
  XLSX.writeFile(wb, "modelo_ciclos_dragagem.xlsx");
};

/** valor da célula de data/hora -> "AAAA-MM-DDTHH:MM" (aceita data do Excel, dd/mm/aaaa hh:mm e AAAA-MM-DD hh:mm) */
function dhCelula(v) {
  if (typeof v === "number") return sIso(v);
  const t = String(v).trim();
  const existe = (s) => { if (sIso(isoS(s)) !== s) throw new Error(`data/hora "${t}" não existe`); return s; };   // ex.: 28/13/2026
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (m) return existe(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T${(m[4] || "0").padStart(2, "0")}:${m[5] || "00"}`);
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (m) return existe(`${m[1]}-${m[2]}-${m[3]}T${(m[4] || "0").padStart(2, "0")}:${m[5] || "00"}`);
  throw new Error(`data/hora "${t}" não reconhecida`);
}
/** número da célula; em texto, o ponto só é milhar se houver vírgula ou, no volume, em grupos de três ("1.200") */
const numCelula = (v, k) => { let t = String(v).trim();
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); else if (k === "volume" && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const x = typeof v === "number" ? v : +t; if (isNaN(x)) throw new Error(`"${v}" não é número`); return x; };

/** campo do ciclo escrito para a prévia */
const verCampo = (k, v) => v == null || v === "" ? "vazio" : HORAS_IMP.has(k) ? fDH(isoS(v)) : typeof v === "number" ? fN(v, v % 1 ? 2 : 0)
  : String(v).length > 60 ? String(v).slice(0, 60) + "…" : String(v);
/** lê a planilha e compara com os ciclos carregados: [{numero, novo, doc, alterados, mudou, velho, erros}]
    mudou = [[campo, antes, depois]]; velho = ciclo alterado no painel depois que o modelo foi baixado */
function lerPlanilhaCiclos(wb) {
  const ws = wb.Sheets["Ciclos"] || wb.Sheets[wb.SheetNames[0]], L = linhasDe(ws);
  const iCab = L.findIndex((r) => (r || []).some((v) => semAcento(v) === "ciclo"));
  if (iCab < 0) throw new Error('não achei a linha de títulos (coluna "Ciclo"); use o modelo');
  const feito = linhasDe(wb.Sheets["Como preencher"]).find((r) => r?.[0] === ROT_MODELO)?.[1];
  const cols = L[iCab].map((v) => CHAVE_COL[semAcento(v)] || null);
  if (!cols.includes("numero")) throw new Error('coluna "Ciclo" não encontrada');
  const atuais = new Map(S.dados.ciclos.map((c) => [c.n, docDoCiclo(c)])), carimbo = new Map(S.dados.ciclos.map((c) => [c.n, c.orig?.em])), vistos = new Set(), out = [];
  L.slice(iCab + 1).forEach((r, i) => {
    if (!r || r.every((v) => v == null || v === "")) return;
    const erros = [], avisos = [], cel = {};
    cols.forEach((k, j) => { const v = r[j]; if (k && v != null && String(v).trim() !== "") cel[k] = v; });
    const numero = cel.numero != null ? +cel.numero : NaN;
    if (!(Number.isInteger(numero) && numero > 0)) return out.push({ linha: iCab + i + 2, numero: cel.numero ?? "—", erros: ["número do ciclo inválido"], alterados: [] });
    if (vistos.has(numero)) erros.push("ciclo repetido na planilha"); vistos.add(numero);
    const base = atuais.get(numero), doc = { ...(base || { numero }) };
    for (const [k, v] of Object.entries(cel)) {
      if (k === "numero") continue;
      try {
        if (HORAS_IMP.has(k)) doc[k] = dhCelula(v);
        else if (k === "cota" || k === "volume") doc[k] = numCelula(v, k);
        else if (k === "batelao") doc[k] = String(v).toUpperCase().replace(/\s+/g, "");
        else if (k === "quadrantes") {
          const q = lerQuadrantes(String(v)), mesmo = base && q.lista.join("/") === lerQuadrantes(base.quadrantes).lista.join("/");
          doc[k] = mesmo ? base.quadrantes : q.erros.length ? String(v).trim() : q.lista.join("/");   // nome antigo do mesmo quadrante não conta como mudança
          const fora = [...q.erros, ...q.lista.filter((x) => window.MAPA_BASE?.malha && !window.MAPA_BASE.malha[x])];
          if (fora.length) avisos.push(`quadrante fora da malha: ${fora.join(", ")}`);
        }
        else doc[k] = String(v).trim();
      } catch (e) { erros.push(`${NOME_CIC[k]}: ${e.message}`); }
    }
    doc.bacia = baciaDosQuadrantes(doc.quadrantes) ?? doc.bacia ?? null;
    const campos = base ? CAMPOS_CIC.filter((k) => String(base[k] ?? "") !== String(doc[k] ?? "")) : [];
    const alterados = base ? campos.map((k) => NOME_CIC[k]) : ["novo ciclo"], mudou = campos.map((k) => [NOME_CIC[k], verCampo(k, base[k]), verCampo(k, doc[k])]);
    const velho = campos.length > 0 && feito != null && carimbo.get(numero) > feito;
    if (velho) avisos.push("alterado no painel depois que este modelo foi baixado: a planilha pode desfazer essa alteração");
    out.push({ linha: iCab + i + 2, numero, novo: !base, visto: { novo: !base, em: carimbo.get(numero) }, doc, alterados, mudou, velho, erros, avisos: alterados.length ? avisos : [] });
  });
  // sequência conferida com os ciclos já lançados mais os da própria planilha; linha sem mudança não é conferida de novo
  const todos = new Map(atuais); out.forEach((l) => l.doc && todos.set(l.numero, l.doc));
  const outros = [...todos].map(([n, d]) => ({ n, bat: d.batelao, ini: isoS(d.inicio_carga), ret: isoS(d.retorno) }));
  for (const l of out) if (l.doc && l.alterados.length) {
    const conf = conferirCiclo(l.doc, outros);
    l.erros.push(...conf.erros); l.avisos.push(...conf.avisos);
    if (l.novo && l.numero > 1 && !todos.has(l.numero - 1)) l.avisos.push(`número fora da sequência: falta o ciclo ${l.numero - 1}`);
  }
  return out;
}

$("#btnLerCiclos").onclick = async () => {
  try {
    const arq = await abrirXlsx($("#arqCiclos"));
    if (!arq) return msg("#resCiclos", "Escolha a planilha de ciclos.", "erro");
    // CSV não guarda o tipo da célula: a biblioteca lê 05/11 como 11 de maio
    if (/\.csv$/i.test(arq.nome)) throw new Error("CSV não é aceito, porque troca o dia com o mês; salve como .xlsx");
    const lidos = lerPlanilhaCiclos(arq.wb);
    const erros = lidos.filter((l) => l.erros.length), mudancas = lidos.filter((l) => !l.erros.length && l.alterados.length);
    IMP.ciclos = { mudancas };
    const lin = [...erros, ...mudancas].sort((a, b) => a.linha - b.linha).map((l) => `<tr><td>${esc(l.numero)}</td>`
      + (l.erros.length ? `<td><span class="tag warn">erro</span></td><td>linha ${l.linha}: ${esc(l.erros.join("; "))}</td>`
        : `<td><span class="tag">${l.novo ? "novo" : "alterado"}</span></td><td>${l.novo ? "novo ciclo" : l.mudou.map(([n, a, d]) => `${esc(n)}: ${esc(a)} → <b>${esc(d)}</b>`).join("<br>")}`
          + (l.avisos.length ? `<br><span class="tag warn">confira</span> ${esc(l.avisos.join("; "))}` : "") + `</td>`) + `</tr>`).join("");
    msg("#resCiclos", `<span class="ok">${lidos.length} ciclos lidos</span> · <b>${mudancas.filter((l) => l.novo).length}</b> novos, `
      + `<b>${mudancas.filter((l) => !l.novo).length}</b> alterados, <b>${lidos.length - mudancas.length - erros.length}</b> sem mudança`
      + (erros.length ? `, <span class="erro">${erros.length} com erro (não serão publicados)</span>` : "")
      + (lin ? `<div class="tbl" style="margin-top:8px;max-height:320px"><table class="ciclos"><tr><th>Ciclo</th><th>Situação</th><th>O que muda</th></tr>${lin}</table></div>` : "")
      + (mudancas.length ? `Confira e clique em <b>Publicar ciclos</b>.` : ""));
    statusFirebase();
  } catch (e) { console.error(e); IMP.ciclos = null; msg("#resCiclos", "Erro ao ler a planilha: " + esc(e.message), "erro"); statusFirebase(); }
};

$("#btnPubCiclos").onclick = async () => {
  const ls = IMP.ciclos?.mudancas || [];
  if (!ls.length) return;
  const velhos = ls.filter((l) => l.velho).map((l) => l.numero);
  if (velhos.length && !confirm(`Ciclo(s) ${velhos.join(", ")}: alguém alterou no painel depois que este modelo foi baixado.\n\nPublicar vai pôr de volta os valores da planilha. Continuar?`)) return;
  const b = $("#btnPubCiclos"); b.disabled = true;
  const total = ls.length; let ok = 0;
  try {
    // shortcut: grava um ciclo por vez (como o formulário); para centenas de ciclos, trocar por gravação em lote
    while (ls.length) {                       // o que já foi gravado sai da lista: repetir continua de onde parou
      const l = ls[0];
      msg("#resCiclos", `Publicando ${ok + 1} de ${total}…`);
      await FB.salvarCiclo({ ...l.doc, volume_ajustado: null }, l.alterados, l.visto);
      ls.shift(); ok++;
    }
    IMP.ciclos = null;
    await recarregarDoFirebase();
    msg("#resCiclos", `Publicado: ${ok} ciclo(s).`, "ok");
  } catch (e) {
    console.error(e);
    msg("#resCiclos", `Falha no ciclo ${ls[0]?.numero ?? "—"}: ` + esc(e.message) + `. Já publicados: ${ok}; faltam ${ls.length}. Clique em Publicar ciclos para continuar de onde parou.` + (/permission/i.test(e.message) ? " — confira as regras do Firestore." : ""), "erro");
  }
  statusFirebase();
};

$("#btnLerCron").onclick = async () => {
  try {
    const mem = await abrirXlsx($("#arqMemoria"));
    if (!mem) return msg("#resCron", "Escolha a memória de avanço.", "erro");
    if (!window.CRONOGRAMA) return msg("#resCron", "Nenhum cronograma em uso: publique a semana no Painel Gerencial (Fechar semana).", "erro");
    const cr = comMemoria(window.CRONOGRAMA, mem);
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
  } catch (e) { console.error(e); msg("#resCron", "Falha ao publicar: " + esc(e.message) + (/permission/i.test(e.message) ? " — confira as regras do Firestore (controles/firebase/firestore.rules)." : ""), "erro"); statusFirebase(); }
};

statusFirebase();
