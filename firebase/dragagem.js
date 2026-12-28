/* Controle de Dragagem no Firestore: controles/dragagem

   controles/dragagem                      resumo: nome, config (fator legado), batimetrias[], ciclos{total, fontes,
                                           aferidos_ate, publicado_em}, cronograma{fonte, memoria,
                                           data_status, publicado_em}, resumo{volume_previsto,
                                           baseline_ini, baseline_fim}  ← o que o index.html (leitura) usa
   controles/dragagem/ciclos/{0001}        um documento por ciclo (horários em "AAAA-MM-DDTHH:MM", hora local)
   controles/dragagem/cronograma/{A1240}   uma atividade do P6 por documento (datas "AAAA-MM-DD")
   controles/cronograma/cronograma/atividades  cronograma comum publicado pelo Painel Gerencial a cada semana (datas e
                                           pesos de todas as atividades do P6): se for mais novo, substitui datas e
                                           pesos das atividades acima pelo ID (volumes e memória continuam daqui)
   controles/dragagem/registros/afericao   divergências aferido × produção
   controles/dragagem/registros/notas_ciclos  notas e correções internas dos ciclos até 28/12/2026 (ciclos é público, não pôr lá)
   controles/dragagem/publicacoes/{auto}   histórico

   O painel trabalha internamente com "linhas" (o formato da planilha consolidada, igual ao
   dados_dragagem.js). Este módulo converte linhas <-> documentos nos dois sentidos. */
import {
  lerControle, lerColecao, lerDoc, atualizarControle, substituirColecao, registrarPublicacao, refControle, refDoc,
  serverTimestamp, paraData, ouvirControle, ouvirColecao, ouvirDoc, transacao, acompanhar,
} from "../../controles/firebase/controles.js";

export const ID = "dragagem";
const INFO = {
  nome: "Controle de Dragagem",
  obra: "WS-F3 — Consórcio Santa Dulce",
  descricao: "Ciclos dos batelões (aferido + produção), cronograma P6 e memória de avanço",
  schema: 1,
};

/* ---------- datas: serial do Excel (dias) / minutos <-> texto ISO local ---------- */
const p2 = (n) => String(n).padStart(2, "0");
const EPOCA = 25569;                                    // 01/01/1970 em serial do Excel
const partes = (dias) => { const d = new Date(Math.round((dias - EPOCA) * 864e5)); return [d.getUTCFullYear(), p2(d.getUTCMonth() + 1), p2(d.getUTCDate()), d]; };
export const minIso = (m) => { if (m == null) return null; const [y, mo, d, x] = partes(m / 1440); return `${y}-${mo}-${d}T${p2(x.getUTCHours())}:${p2(x.getUTCMinutes())}`; };
export const isoMin = (s) => { if (!s) return null; const [a, b] = s.split("T"), [y, mo, d] = a.split("-").map(Number), [h, mi] = (b || "00:00").split(":").map(Number);
  return Math.round(Date.UTC(y, mo - 1, d, h, mi) / 6e4) + EPOCA * 1440; };
export const serialIso = (s) => { if (s == null) return null; const [y, mo, d] = partes(Math.floor(s)); return `${y}-${mo}-${d}`; };
export const isoSerial = (s) => (s ? Math.round(isoMin(s) / 1440) : null);
const fmtData = (t) => { const d = paraData(t); return d ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : null; };

/* ---------- ciclos: linhas <-> documentos ---------- */
const CAB = ["BACIA", "QUADRANTE", "ELEV.", "NOME", "NÚMERO", "DATA", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO",
  "DATA", "HORÁRIO", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO", "TEMPO", "(M3)", "(M3)"];
const dm = (d, f) => (d == null || f == null ? null : Math.round(d) * 1440 + Math.round(f * 1440));
const ehCiclo = (l) => l && typeof l[5] === "number" && typeof l[1] === "string";

export function cfgDeLinhas(linhas) {
  const v = (i) => (linhas[i] && linhas[i][27] != null ? linhas[i][27] : null), r = (i) => (linhas[i] && linhas[i][26]) || null;
  const cfg = { batimetria: v(1), rotulo_batimetria: r(1), acumulado: v(2), rotulo_acumulado: r(2), fator: v(3) };
  if (cfg.fator == null && cfg.batimetria && cfg.acumulado) cfg.fator = cfg.batimetria / cfg.acumulado;
  return cfg;
}

export function ciclosDeLinhas(linhas, meta) {
  return linhas.filter(ehCiclo).map((l) => {
    const n = l[5], o = meta?.ciclos?.[n] || {};
    const sai = dm(l[11], l[12]);
    let des = null;
    if (sai != null && l[13] != null) { des = Math.floor(sai / 1440) * 1440 + Math.round(l[13] * 1440); if (des < sai) des += 1440; }
    return {
      numero: n, bacia: l[1], quadrantes: l[2] ?? null, cota: l[3] ?? null, batelao: l[4] ?? null,
      inicio_carga: minIso(dm(l[6], l[7])), fim_carga: minIso(dm(l[8], l[9])), saida: minIso(sai),
      despejo: minIso(des), retorno: minIso(dm(l[14], l[15])),
      volume: typeof l[18] === "number" ? l[18] : null, volume_ajustado: typeof l[19] === "number" ? l[19] : null,
      fonte: o.fonte ?? null, rdo: o.rdo ?? null, obs_rdo: o.obs ?? null,
    };
  });
}

export function linhasDeCiclos(ciclos, cfg = {}) {
  const linhas = Array.from({ length: 5 }, () => Array(28).fill(null));
  linhas[1][1] = "CICLO DA DRAGAGEM - CONSOLIDADO (aferido + produção)";
  if (cfg.fator) {
    linhas[1][26] = cfg.rotulo_batimetria || "Resultado Batimetria:"; linhas[1][27] = cfg.batimetria;
    linhas[2][26] = cfg.rotulo_acumulado || "Acumulado:"; linhas[2][27] = cfg.acumulado;
    linhas[3][26] = "Fator de ajuste:"; linhas[3][27] = cfg.fator;
  }
  CAB.forEach((t, i) => (linhas[4][i + 1] = t));
  // despejo com a data junto: na planilha antiga só há o horário, e o despejo pode ser mais de 24 h depois da saída
  const dia = (m) => (m == null ? null : Math.floor(m / 1440)), fr = (m) => (m == null ? null : (m % 1440) / 1440);
  for (const c of [...ciclos].sort((a, b) => a.numero - b.numero)) {
    const ini = isoMin(c.inicio_carga), fim = isoMin(c.fim_carga), sai = isoMin(c.saida), des = isoMin(c.despejo), ret = isoMin(c.retorno);
    linhas.push([null, c.bacia, c.quadrantes, c.cota, c.batelao, c.numero, dia(ini), fr(ini), dia(fim), fr(fim), null,
      dia(sai), fr(sai), des == null ? null : des / 1440, dia(ret), fr(ret), null, null, c.volume, c.volume_ajustado]);
  }
  return linhas;
}

/** Carimbo da última edição do ciclo (ms; null = nunca editado no painel): diz se alguém mexeu depois que a tela abriu. */
const emMs = (c) => c.editado_em?.toMillis?.() ?? null;
export function metaDeCiclos(ciclos, principal, afericao) {
  const pc = principal?.ciclos || {};
  return {
    arquivo: "Firebase", fontes: pc.fontes || {}, modificado: pc.gerado_em || "", aferidos_ate: pc.aferidos_ate ?? null,
    ciclos: Object.fromEntries(ciclos.map((c) => [c.numero, { fonte: c.fonte, rdo: c.rdo, obs: c.obs_rdo, em: emMs(c) }])),
    divergencias: afericao?.divergencias || [],
  };
}

/* ---------- cronograma ---------- */
const DATAS_CR = ["bl_ini", "bl_fim", "ini", "fim"];
export function cronogramaParaDocs(cr) {
  return cr.atividades.map((a, i) => {
    const d = { ...a, ordem: i };
    DATAS_CR.forEach((k) => (d[k] = serialIso(a[k])));
    Object.keys(d).forEach((k) => d[k] === undefined && (d[k] = null));
    return d;
  });
}
export function cronogramaDeDocs(info, docs) {
  return {
    fonte: info?.fonte || null, memoria: info?.memoria || null, data_status: isoSerial(info?.data_status),
    atividades: docs.map(({ _id, ordem, ...a }) => { const x = { ...a }; DATAS_CR.forEach((k) => (x[k] = isoSerial(a[k]))); return x; }),
  };
}
/** Aplica o cronograma comum (P6 da semana, publicado pelo Painel Gerencial) se ele for mais novo que o publicado
    aqui: datas, pesos e "real" de cada atividade, pelo ID. Volumes, memória e zonas continuam os daqui.
    p6Novo = true avisa a aba Atualizar dados que vale republicar (atualiza também o resumo da página pública). */
export function comP6(cr, doc) {
  let P = null; try { P = doc?.dados ? JSON.parse(doc.dados) : null; } catch (e) { console.warn("Cronograma comum inválido", e); }
  const ds = isoSerial(P?.dataRef);
  if (!P?.ativ || !ds || (cr.data_status != null && cr.data_status > ds)) return cr;
  // curva diária do P6 com o 1º dia em serial do Excel: [serial, v0, v1, ...] (pontos-base do total da atividade)
  const curva = (c) => (c ? [isoSerial(c[0]), ...c.slice(1)] : null);
  // republicar também quando o publicado ainda não tem as curvas (a página pública usa a da linha de base)
  const novo = cr.data_status == null || ds > cr.data_status || cr.atividades.some((a) => P.cp?.[a.id] && !a.cp);
  const atividades = cr.atividades.map((a) => {
    const x = P.ativ[a.id]; if (!x) return a;
    return { ...a, bl_ini: isoSerial(x[0]), bl_fim: isoSerial(x[1]), ini: isoSerial(x[2]), fim: isoSerial(x[3]), peso: x[4], ini_real: !!x[5], fim_real: !!x[6],
      cp: curva(P.cp?.[a.id]) || a.cp || null, ct: curva(P.ct?.[a.id]) || a.ct || null };
  });
  return { ...cr, fonte: P.fonte, data_status: ds, atividades, p6Novo: novo };
}
/** volume previsto, período da dragagem na baseline e, por atividade, só bacia + datas da baseline + volume + curva diária
    da linha de base no P6 (cp, 1º dia em serial do Excel) (o que a
    página de leitura precisa para a curva prevista; liberado pelo usuário em 04/12/2026 — nomes, tendência P6, pesos e
    a aba Cronograma continuam restritos) */
export function resumoDoCronograma(cr, emSerial = false) {
  const at = (cr?.atividades || []).filter((a) => a.tipo === "dragagem");
  const bl = at.filter((a) => a.bl_ini != null && a.bl_fim != null);
  const ini = bl.length ? Math.min(...bl.map((a) => a.bl_ini)) : null, fim = bl.length ? Math.max(...bl.map((a) => a.bl_fim)) : null;
  const bacia = (a) => (/bacia norte/i.test(a.nome || "") ? "NORTE" : /bacia sul/i.test(a.nome || "") ? "SUL" : a.bloco?.startsWith("norte") ? "NORTE" : a.bloco ? "SUL" : null);
  const lista = bl.filter((a) => a.vol > 0).map((a) => ({ bacia: bacia(a), bl_ini: a.bl_ini, bl_fim: a.bl_fim, vol: a.vol, ...(a.cp ? { cp: a.cp } : {}) }));
  const r = { volume_previsto: at.reduce((s, a) => s + (a.vol || 0), 0) || null, baseline_ini: ini, baseline_fim: fim, baseline_atividades: lista };
  if (!emSerial) return { ...r, baseline_ini: serialIso(ini), baseline_fim: serialIso(fim),
    baseline_atividades: lista.map((a) => ({ ...a, bl_ini: serialIso(a.bl_ini), bl_fim: serialIso(a.bl_fim) })) };
  return r;
}

/* ---------- leitura ---------- */
/** Parte pública (qualquer um lê): resumo + ciclos. */
export async function lerPublico() {
  const [principal, ciclos] = await Promise.all([lerControle(ID), lerColecao(ID, "ciclos", "numero")]);
  return principal ? { principal, ciclos } : { principal: null, ciclos: [] };
}
/** Parte restrita (as regras exigem login com o papel certo): cronograma e/ou aferição. */
export async function lerRestrito({ cronograma = false, afericao = false } = {}) {
  const [af, atividades, p6] = await Promise.all([
    afericao ? lerDoc(ID, "registros", "afericao") : null,
    cronograma ? lerColecao(ID, "cronograma", "ordem") : [],
    cronograma ? lerDoc("cronograma", "cronograma", "atividades").catch(() => null) : null,
  ]);
  return { afericao: af, atividades, p6 };
}
/** Lê do Firestore. completo = true traz também aferição e cronograma (editores). */
export async function lerDragagem({ completo = false } = {}) {
  const p = await lerPublico();
  if (!p.principal || !completo) return { ...p, afericao: null, atividades: [] };
  return { ...p, ...(await lerRestrito({ cronograma: true })) };
}

/** Leitura em tempo real. publico() falha se o servidor não responder (a página usa a reserva local), mas continua
    ouvindo: quando a conexão volta, aoMudar recebe os dados. publico()/restrito() resolvem com os dados na primeira resposta do servidor
    (substituem lerPublico/lerRestrito, sem ler duas vezes); depois de ativar(aoMudar), cada mudança
    publicada por qualquer pessoa chama aoMudar(d) com tudo atualizado (agrupado em 400 ms, para uma
    publicação de 90 ciclos virar uma atualização só). */
export function vigiar() {
  const est = { principal: null, ciclos: [], afericao: null, atividades: [], p6: null }, paradas = [];
  let aoMudar = null, t = null, caiu = false, mudou = false;     // mudou: chegou algo antes de ativar()
  const dados = () => (est.principal ? { ...est } : { principal: null, ciclos: [], afericao: null, atividades: [] });
  const avisar = () => { if (!aoMudar) { mudou = true; return; } clearTimeout(t); t = setTimeout(() => aoMudar(dados()), 400); };
  const parte = (nome, assinar) => new Promise((ok, falha) => {
    let primeira = true;
    paradas.push(assinar(
      (v) => { est[nome] = v; if (primeira) { primeira = false; ok(); } else avisar(); },
      (e) => { if (primeira) { primeira = false; falha(e); } else console.warn(`Tempo real (${nome}):`, e); },
    ));
  });
  return {
    publico: () => Promise.race([
      Promise.all([
        parte("principal", (cb, e) => ouvirControle(ID, cb, e)),
        parte("ciclos", (cb, e) => ouvirColecao(ID, "ciclos", "numero", cb, e)),
      ]).then(() => { if (caiu) avisar(); return dados(); }),
      new Promise((_, falha) => addEventListener("sem-conexao", () => { caiu = true; falha(new Error("sem conexão com o servidor")); }, { once: true })),
    ]),
    restrito: ({ cronograma = false, afericao = false } = {}) => Promise.all([
      afericao && parte("afericao", (cb, e) => ouvirDoc(ID, "registros", "afericao", cb, e)),
      cronograma && parte("atividades", (cb, e) => ouvirColecao(ID, "cronograma", "ordem", cb, e)),
      cronograma && parte("p6", (cb, e) => ouvirDoc("cronograma", "cronograma", "atividades", cb, e)).catch((e) => console.warn("Cronograma comum:", e)),
    ]).then(dados),
    ativar: (fn) => { aoMudar = fn; if (mudou) avisar(); },
    parar: () => { clearTimeout(t); paradas.splice(0).forEach((f) => f()); },
  };
}

/** Lista de batimetrias em texto comparável (para saber se alguém publicou outra). */
const batTexto = (l) => JSON.stringify((l || []).map((b) => [b.data, b.volume, b.tipo || "acumulado", b.obs || null]));

/** Coloca o que veio do Firestore nas variáveis globais que o painel (painel/app.js) usa. */
export function aplicarNoPainel(d, completo) {
  const p = d.principal;
  window.DRAGAGEM_PADRAO = { linhas: linhasDeCiclos(d.ciclos, p.config || {}), meta: metaDeCiclos(d.ciclos, p, d.afericao) };
  const r = p.resumo || {};
  window.RESUMO_DRAGAGEM = { volume_previsto: r.volume_previsto || null, baseline_ini: isoSerial(r.baseline_ini), baseline_fim: isoSerial(r.baseline_fim),
    baseline_atividades: Array.isArray(r.baseline_atividades) ? r.baseline_atividades.map((a) => ({ ...a, bl_ini: isoSerial(a.bl_ini), bl_fim: isoSerial(a.bl_fim) })) : [] };
  if (completo && d.atividades.length) window.CRONOGRAMA = comP6(cronogramaDeDocs(p.cronograma, d.atividades), d.p6);
  // batimetrias cadastradas (fator de ajuste por período); sem a lista, o painel usa o resultado único do legado
  // calendário do recurso de avanço no P6 (dias da semana úteis + folgas), só para a curva prevista; não aparece em tela
  const cal = p.calendario_avanco;
  window.CALENDARIO_AVANCO = cal && Array.isArray(cal.uteis) ? { uteis: cal.uteis, folgas: (cal.folgas || []).map(isoSerial) } : null;
  window.BATIMETRIAS = Array.isArray(p.batimetrias)
    ? p.batimetrias.map((b) => ({ data: isoSerial(b.data), volume: b.volume, tipo: b.tipo || "acumulado", obs: b.obs || "" }))
    : undefined;
  window.BATIMETRIAS_VISTAS = batTexto(p.batimetrias);
  // última atualização = o carimbo mais recente entre a publicação dos ciclos, a do resumo e a edição de cada ciclo
  const ult = [p.ciclos?.publicado_em, p.atualizado_em, ...d.ciclos.map((c) => c.editado_em)]
    .map(paraData).filter(Boolean).reduce((a, b) => (b > a ? b : a), null);
  const quando = ult ? `${ult.toLocaleDateString("pt-BR")} às ${ult.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : null;
  window.FONTE_DADOS = (quando ? `Última atualização: ${quando} · ` : "") + `${d.ciclos.length} ciclos`;
}

/* ---------- publicação (secret.html) ---------- */
const nomeDoc = (c) => String(c.numero).padStart(4, "0");

/** Ciclos lançados/editados à mão no painel (fonte "manual"), por número. */
/** Publica o cronograma (formato window.CRONOGRAMA) e o resumo usado pela página de leitura. */
export async function publicarCronograma(cr) {
  if (!cr?.atividades?.length) throw new Error("cronograma vazio");
  const r = await acompanhar(substituirColecao(ID, "cronograma", cronogramaParaDocs(cr), (a) => a.id));
  await atualizarControle(ID, {
    ...INFO,
    cronograma: { fonte: cr.fonte || null, memoria: cr.memoria || null, data_status: serialIso(cr.data_status), publicado_em: serverTimestamp() },
    resumo: resumoDoCronograma(cr),
  });
  await registrarPublicacao(ID, { tipo: "cronograma", quantidade: cr.atividades.length, removidos: r.removidos, arquivos: [cr.fonte, cr.memoria].filter(Boolean) });
  return { ...r, total: cr.atividades.length };
}

/** Grava um ciclo lançado/editado no painel (documento completo, fonte "manual").
    alterados = nomes dos campos que mudaram (vai para o histórico de publicações).
    visto = { novo, em }: como o ciclo estava quando a tela abriu; se mudou no servidor, recusa em vez de sobrescrever. */
export async function salvarCiclo(ciclo, alterados = [], visto = {}) {
  if (!(ciclo.numero > 0)) throw new Error("número do ciclo inválido");
  const doc = { ...ciclo, fonte: "manual", editado_em: serverTimestamp() };
  Object.keys(doc).forEach((k) => doc[k] === undefined && (doc[k] = null));
  const ref = refDoc(ID, "ciclos", nomeDoc(ciclo));
  return transacao(async (tx) => {
    const atual = await tx.get(ref), principal = await tx.get(refControle(ID));
    if (atual.exists() && (visto.novo || emMs(atual.data()) !== visto.em)) throw new Error(visto.novo
      ? `o ciclo ${ciclo.numero} já foi lançado, por outra pessoa ou por uma tentativa anterior; recarregue a página e confira`
      : `outra pessoa alterou o ciclo ${ciclo.numero} depois que você abriu; nada foi gravado. Feche, confira os dados novos e edite de novo`);
    const total = (principal.data()?.ciclos?.total || 0) + (atual.exists() ? 0 : 1);
    tx.set(ref, doc);
    tx.set(refControle(ID), { ciclos: { total, publicado_em: serverTimestamp() }, atualizado_em: serverTimestamp() }, { merge: true });
    // histórico com o valor antigo e o novo de cada campo que mudou (o antigo é o do servidor, não o da tela)
    const velho = atual.data() || {}, mudou = Object.keys(ciclo).filter((k) => !SEM_HIST.includes(k) && (velho[k] ?? null) !== doc[k]);
    const so = (o) => Object.fromEntries(mudou.map((k) => [k, o[k] ?? null]));
    registrarPublicacao(ID, { tipo: "ciclo", numero: ciclo.numero, rdo: ciclo.rdo || null, campos: alterados,
      antes: atual.exists() ? so(velho) : null, depois: so(doc), arquivos: [] }, tx);
    return { total };
  });
}
const SEM_HIST = ["volume_ajustado"];

/** Exclui um ciclo lançado por engano; o documento inteiro fica no histórico (publicacoes, campo antes). */
export async function excluirCiclo(numero, visto = {}) {
  const ref = refDoc(ID, "ciclos", nomeDoc({ numero }));
  return transacao(async (tx) => {
    const atual = await tx.get(ref), principal = await tx.get(refControle(ID));
    if (!atual.exists()) throw new Error(`o ciclo ${numero} já não existe; recarregue a página`);
    if (emMs(atual.data()) !== visto.em) throw new Error(`outra pessoa alterou o ciclo ${numero} depois que você abriu; nada foi excluído. Feche e confira os dados novos`);
    const total = Math.max(0, (principal.data()?.ciclos?.total || 0) - 1);
    tx.delete(ref);
    tx.set(refControle(ID), { ciclos: { total, publicado_em: serverTimestamp() }, atualizado_em: serverTimestamp() }, { merge: true });
    registrarPublicacao(ID, { tipo: "ciclo excluído", numero, antes: atual.data(), depois: null, arquivos: [] }, tx);
    return { total };
  });
}

/** Grava a lista de batimetrias ([{data "AAAA-MM-DD", volume, tipo "acumulado"|"periodo", obs}]).
    vistas = window.BATIMETRIAS_VISTAS de quando a tela leu a lista; se outra foi publicada, recusa. */
export async function salvarBatimetrias(lista, vistas) {
  return transacao(async (tx) => {
    const p = await tx.get(refControle(ID));
    if (batTexto(p.data()?.batimetrias) !== vistas) throw new Error("outra pessoa alterou as batimetrias; nada foi gravado. Recarregue a página e refaça a mudança");
    tx.set(refControle(ID), { batimetrias: lista, atualizado_em: serverTimestamp() }, { merge: true });
    registrarPublicacao(ID, { tipo: "batimetrias", quantidade: lista.length, arquivos: [] }, tx);
    return { total: lista.length, vistas: batTexto(lista) };
  });
}

export { lerControle, paraData, fmtData };
