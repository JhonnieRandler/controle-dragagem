/* Modo relatório: folha 16:9 (1600×900) com o resumo da dragagem, para prints e apresentações.
   Mesmo formato do modo relatório do controle de estacas. Carregado depois de painel/app.js e usa as
   funções e o estado dele (S, CR, geoMapa, curvasAtividades…). Fica tudo dentro desta função para não
   colidir com os nomes globais do app.js.
   Os números independem dos filtros do Painel: toda a obra, volume ajustado pela batimetria, ciclos pela
   data do DESPEJO, como o quadro de check-out e o item 3 dos RDOs da Náutica (o fator de
   batimetria de cada ciclo continua escolhido pela data de início do carregamento, no app.js). Abrir direto: index.html#relatorio */
(function () {
  "use strict";
  // cores fixas (tema claro) — a folha é sempre clara, também no PNG e no PDF
  const COR = { card: "#ffffff", ink: "#1d2733", muted: "#6b7684", line: "#dde3ea", grid: "#e9edf1", chip: "#eef3f7",
    "cell-line": "#c9d1d9", "cell-empty": "#f0f2f4", "s-ts12": "#257de0", "s-ts13": "#f47230", "s-norte": "#008a17", "s-sul": "#6a4ce2" };
  const SEQ = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
  const literal = (svg) => svg.replace(/var\(--([\w-]+)\)/g, (m, k) => COR[k] || "#888");
  const pc = (v, d = 1) => v == null || isNaN(v) ? "—" : fN(v * 100, d) + "%";

  document.body.insertAdjacentHTML("beforeend", `
  <div id="rel" class="rel" hidden>
    <div class="rel-bar">
      <b>Modo relatório</b><button type="button" class="btn rel-ft" aria-expanded="false">Filtros</button>
    <div class="rel-fil">
      <label>Produção <select id="relPer"><option value="7">Últimos 7 dias</option><option value="sem">Semana atual</option><option value="semAnt">Semana anterior</option><option value="mes">Mês atual</option><option value="mesAnt">Mês anterior</option><option value="tudo">Desde o início</option><option value="pers">Personalizado</option></select></label>
      <span class="rel-dt"><label>de <input type="date" id="relDe"></label><label>até <input type="date" id="relAte"></label></span>
      <label id="relVerL" hidden>Versão <select id="relVer"><option value="cron">Com cronograma</option><option value="geral">Geral (sem cronograma)</option></select></label>
      <label>Mapa <select id="relMapa"><option value="acu">Acumulado</option><option value="per">Só o período</option></select></label>
      </div>
    <div class="rel-ac"><button class="btn" id="relPng"><span class="rel-longo">Baixar imagem (PNG)</span><span class="rel-curto">Imagem</span></button><button class="btn" id="relImprimir"><span class="rel-longo">Imprimir / PDF</span><span class="rel-curto">PDF</span></button><button class="btn primary rel-x" id="relFechar">Fechar<span class="rel-longo"> (Esc)</span></button></div>
  </div>
    <div class="rel-palco" id="relPalco"><div class="rel-folha" id="relFolha"></div></div>
  </div>`);
  const REL = { per: "7", de: null, ate: null, mapa: "acu", ver: "cron" };
  // versão com cronograma só para quem vê o cronograma (sem CR, a geral é a única)
  const comCron = () => !!(CR && ATV().length) && REL.ver === "cron";

  /* ---------- datas ---------- */
  const hojeS = () => { const d = new Date(); return d2s(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const segunda = (d) => d - ((d - 2) % 7 + 7) % 7;
  function periodo() {
    const hj = Math.min(hojeS(), Math.max(S.max, S.min)), x = s2d(hj), mes = d2s(x.getUTCFullYear(), x.getUTCMonth() + 1, 1);
    const mesAnt = d2s(x.getUTCFullYear(), x.getUTCMonth(), 1), seg = segunda(hj);
    const pre = { "7": [hj - 6, hj], sem: [seg, hj], semAnt: [seg - 7, seg - 1], mes: [mes, hj], mesAnt: [mesAnt, mes - 1], tudo: [S.min, hj] };
    let [a, b] = REL.per === "pers" ? [REL.de ?? hj - 6, REL.ate ?? hj] : pre[REL.per] || pre["7"];
    if (a > b) [a, b] = [b, a];
    $("#relDe").value = fIso(a); $("#relAte").value = fIso(b); $("#relPer").value = REL.per;
    return [a, b];
  }

  /* ---------- números ---------- */
  const dia = (c) => c.t.des;                                     // batelão despachado: conta no dia do despejo
  function execAtiv(corte) {                                      // id -> Map(dia -> m³ ajustado), rateado entre quadrantes
    const m = new Map(), add = (id, d, v) => { if (!m.has(id)) m.set(id, new Map()); const x = m.get(id); x.set(d, (x.get(d) || 0) + v); };
    for (const c of S.dados.ciclos) {
      const r = dia(c); if (r == null || c.vol == null || r >= corte) continue;
      const qs = c.quads.length ? c.quads : [null], v = (c.volAj ?? 0) / qs.length;
      qs.forEach((q) => add(zonaDe(q) || "sem", Math.floor(r), v));
    }
    return m;
  }
  function calcular(de, ate) {
    const corte = ate + 1, todos = S.dados.ciclos.filter((c) => c.vol != null && dia(c) != null && dia(c) < corte);
    const acu = todos.reduce((s, c) => s + (c.volAj ?? 0), 0), pct = acu / VOLUME_PROJETO, resta = Math.max(0, VOLUME_PROJETO - acu);
    const R = { corte, acu, pct, resta, nTodos: todos.length };
    // previsto na data: com cronograma, a soma das atividades (mesma curva da aba Cronograma); sem, a curva da baseline publicada no resumo (Painel)
    if (comCron()) {
      const ex = execAtiv(corte), ids = [...ATV().map((a) => a.id), "sem"], cv = curvasAtividades(ids, ex, corte);
      R.bl = cv.bl(ate) / cv.vTot; R.p6 = cv.p6(ate) / cv.vTot; R.prevFonte = "cronograma";
      R.ativ = ATV().filter((a) => a.vol > 0).map((a) => {
        const c1 = curvasAtividades([a.id], ex, corte);
        return { a, E: c1.E, pct: c1.E / a.vol, bl: c1.bl(ate) / a.vol, p6: c1.p6(ate) / a.vol };
      });
      R.sem = somaAte(ex.get("sem"), corte);
    } else {
      const B = periodoBaseline();
      R.bl = B ? blFrac(ate) : null; R.prevFonte = "baseline";
    }
    // período
    const cs = S.dados.ciclos.filter((c) => { const r = dia(c); return r != null && r >= de && r < corte; });
    const comVol = cs.filter((c) => c.vol != null);
    const ds = S.dados.ciclos.filter((c) => c.vol != null && dia(c) != null).map((c) => Math.floor(dia(c)));
    const ini = Math.max(de, Math.min(...ds)), fim = Math.max(ini, Math.min(ate, Math.max(...ds)));
    const dias = fim - ini + 1, vol = comVol.reduce((s, c) => s + (c.volAj ?? 0), 0), volNom = comVol.reduce((s, c) => s + c.vol, 0);
    const B = periodoBaseline();
    const porDia = new Map(); comVol.forEach((c) => { const d = Math.floor(dia(c)); porDia.set(d, (porDia.get(d) || 0) + (c.volAj ?? 0)); });
    Object.assign(R, { cs, comVol, vol, volNom, dias, ritmo: comVol.length ? vol / dias : 0, porDia, diasProd: porDia.size,
      prodPrev: B ? VOLUME_PROJETO / B.dias : null,
      tCarga: media(comVol.map((c) => c.h.carga)), tTot: media(comVol.map((c) => c.h.total)),
      porCiclo: todos.length ? acu / todos.length : 0 });
    R.prev = R.ritmo > 0 ? fim + R.resta / R.ritmo : null;
    R.fimBL = B?.fim ?? null;                                     // término da dragagem na baseline
    R.cicRest = R.porCiclo > 0 ? Math.ceil(R.resta / R.porCiclo) : null;
    return R;
  }

  /* ---------- mapa (SVG com cores fixas, para o PNG e a impressão) ---------- */
  function svgMapa(R, de, W, H) {
    if (!window.MAPA_BASE) return "";
    const { M, vis, box: [x0, y0, x1, y1], base, dCel, lab } = geoMapa();
    const ini = REL.mapa === "acu" ? -Infinity : de, ag = new Map();
    for (const c of S.dados.ciclos) {
      const r = dia(c); if (r == null || r < ini || r >= R.corte || c.vol == null) continue;
      for (const q of c.quads) ag.set(q, (ag.get(q) || 0) + (c.volAj ?? 0) / c.quads.length);
    }
    const mx = Math.max(1, ...ag.values()), nC = SEQ.length, classe = (v) => Math.min(nC - 1, Math.floor(v / mx * nC));
    let o = base, rot = "";
    vis.forEach((q) => {
      const v = ag.get(q), fill = v ? SEQ[classe(v)] : "transparent", [cx, cy] = lab[q];
      const corTxt = v ? (luz(fill) < 0.2 ? "#fff" : "#0b1a2e") : COR.muted;
      o += `<path d="${dCel(q)}" stroke-linejoin="round" fill="${fill}" stroke="${COR["cell-line"]}" stroke-width=".4"/>`;
      rot += `<text x="${cx.toFixed(1)}" y="${(cy + 1.4).toFixed(1)}" text-anchor="middle" font-size="${PEQ(q) ? 3 : 3.6}" fill="${corTxt}"${v ? "" : ' opacity=".5"'}>${q}</text>`;
    });
    o += rot + rotulosMapa(!R.ativ);
    if (R.ativ) { const p = new Map(R.ativ.map((x) => [x.a.id, x.pct])); o += contornosZonas((at) => (p.has(at.id) ? pc(p.get(at.id)) : "")); }
    o += norteEscala();
    // enquadra a planta no retângulo W×H sem distorcer
    let x = x0, y = y0, w = x1 - x0, h = y1 - y0; const ar = W / H;
    if (w / h < ar) { const nw = h * ar; x -= (nw - w) / 2; w = nw; } else { const nh = w / ar; y -= (nh - h) / 2; h = nh; }
    const leg = SEQ.map((c, i) => [c, `${fN(i * mx / nC)}–${fN((i + 1) * mx / nC)}`]);
    return {
      svg: literal(`<svg viewBox="${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${W}" height="${H}" font-family="Segoe UI,Arial,sans-serif">${o}</svg>`),
      leg, n: ag.size,
    };
  }

  /* barras da produção diária no período */
  function svgBarras(R, de, ate, W, H) {
    const n = ate - de + 1; if (n < 1) return "";
    const sem = n > 45, k = (d) => (sem ? segunda(d) : d), mapa = new Map();
    for (let d = de; d <= ate; d++) mapa.set(k(d), 0);
    for (const [d, v] of R.porDia) if (mapa.has(k(d))) mapa.set(k(d), mapa.get(k(d)) + v);
    const ks = [...mapa.keys()], mx = Math.max(1, ...mapa.values()), bw = W / ks.length, pb = 18, ph = H - pb - 14;
    const meta = R.prodPrev ? R.prodPrev * (sem ? 7 : 1) : null, ym = (v) => 14 + ph - Math.min(1, v / Math.max(mx, meta || 0)) * ph;
    const passo = Math.ceil(ks.length / 12);
    let o = "";
    ks.forEach((d, i) => {
      const v = mapa.get(d), y = ym(v), x = i * bw;
      o += `<rect x="${(x + bw * 0.15).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(14 + ph - y).toFixed(1)}" rx="2" fill="${COR["s-ts12"]}"/>`;
      if (v && ks.length <= 16) o += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" font-size="10" fill="${COR.ink}">${fN(v)}</text>`;
      if (i % passo === 0) o += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="10" fill="${COR.muted}">${sem ? "sem " : ""}${fDataC(d)}</text>`;
    });
    if (meta) { const y = ym(meta).toFixed(1); o += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${COR.ink}" stroke-dasharray="4 3" stroke-width="1"/><text x="${W - 2}" y="${(+y - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${COR.ink}">previsto ${fN(meta)} m³/${sem ? "sem" : "dia"}</text>`; }
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI,Arial,sans-serif"><line x1="0" x2="${W}" y1="${14 + ph}" y2="${14 + ph}" stroke="${COR.line}"/>${o}</svg>`;
  }

  /* ---------- folha ---------- */
  const barra = (r, b, t, alta) => `<div class="rf-barra${alta ? " alta" : ""}"><i style="width:${Math.min(100, r * 100)}%"></i>`
    + (b != null ? `<b class="mk-bl" style="left:${Math.min(100, b * 100)}%"></b>` : "") + (t != null ? `<b class="mk-td" style="left:${Math.min(100, t * 100)}%"></b>` : "") + `</div>`;
  const desvio = (r, p) => { if (p == null) return ""; const d = (r - p) * 100; return `<span class="${d < -0.005 ? "rf-neg" : "rf-pos"}">${d >= 0 ? "+" : ""}${fN(d, 2)}%</span>`; };

  function render() {
    if ($("#rel").hidden || !S.dados) return;
    const [de, ate] = periodo(), R = calcular(de, ate);
    $("#relVerL").hidden = !(CR && ATV().length); $("#relVer").value = REL.ver;
    const nomePer = { "7": "Últimos 7 dias", sem: "Semana atual", semAnt: "Semana anterior", mes: "Mês atual", mesAnt: "Mês anterior", tudo: "Desde o início", pers: "Produção no período" }[REL.per];
    const temP6 = R.p6 != null, DS = CR?.data_status;
    const mapa = svgMapa(R, de, 968, 470);
    // cartões de baixo: atividades do cronograma (quem vê o cronograma) ou bacias e batelões (público)
    let cards;
    if (R.ativ) cards = R.ativ.map((x) => `<div class="rf-seg"><div class="rf-seg-n">${esc(x.a.rotulo)} <small>${x.a.id}</small></div><div class="rf-seg-v">${pc(x.pct)}</div>${barra(x.pct, x.bl, temP6 ? x.p6 : null)}
      <div class="rf-seg-q">${fN(x.E)} de ${fN(x.a.vol)} m³</div>
      <div class="rf-seg-p">${temP6 ? `<span><i class="t"></i>tendência ${pc(x.p6)}</span>` : ""}<span><i class="b"></i>baseline ${pc(x.bl)}</span></div></div>`).join("");
    else {
      const ate1 = (f) => S.dados.ciclos.filter((c) => c.vol != null && dia(c) != null && dia(c) < R.corte && f(c));
      const soma = (l, rateio) => l.reduce((s, c) => s + (c.volAj ?? 0) * (rateio ? rateio(c) : 1), 0);
      const grupos = [
        ...["NORTE", "SUL"].map((b) => { const l = ate1((c) => c.pesoB[b] > 0); return [`Bacia ${b[0] + b.slice(1).toLowerCase()}`, soma(l, (c) => c.pesoB[b]), l.length]; }),
        ...[...new Set(S.dados.ciclos.map((c) => c.bat))].sort().map((t) => { const l = ate1((c) => c.bat === t); return [`Batelão ${t}`, soma(l), l.length]; }),
      ];
      cards = grupos.map(([n, v, k]) => `<div class="rf-seg"><div class="rf-seg-n">${esc(n)}</div><div class="rf-seg-v">${fN(v)} <small>m³</small></div><div class="rf-seg-q">${k} ciclos · ${pc(v / R.acu)} do dragado</div></div>`).join("");
    }
    const P = S.dados.bat, bats = P?.per?.length ? P.per.slice(-3).map((p) => `<div><b>${fN(p.acu)} <small>m³</small></b><span>${esc(p.b.obs || "Batimetria")} · ${fData(p.ate)}</span></div>`).join("") : `<p class="rf-vazio">Sem batimetria cadastrada</p>`;
    $("#relFolha").innerHTML = `
      <div class="rf-cab">
        <div><h1>Avanço da dragagem</h1><p>Bacia de evolução · WS-F3 — Consórcio Santa Dulce</p></div>
        <div class="rf-cab-d"><span>Posição em</span><b>${fData(ate)}</b></div>
      </div>
      <div class="rf-faixa"></div>
      <div class="rf-corpo">
        <div class="rf-esq">
          <div class="rf-card rf-planta"><div class="rf-card-t"><h3>Mapa de quadrantes</h3><span class="rf-chip">${REL.mapa === "acu" ? `Volume acumulado até ${fDataC(ate)}` : `Volume de ${fDataC(de)} a ${fDataC(ate)}`} · ${mapa ? mapa.n : 0} quadrantes</span></div>
            ${mapa ? mapa.svg : '<div class="rf-vazio">Base do mapa indisponível</div>'}
            <div class="rf-leg">${mapa ? mapa.leg.map(([c, t]) => `<span><i style="background:${c}"></i>${t} m³</span>`).join("") : ""}
              ${R.ativ ? `<span><i class="ln"></i>Atividade do cronograma (% executado)</span>` : `<span><i class="q" style="background:${COR.chip};border-color:${COR.muted}"></i>Divisa de platô ou bacia</span>`}</div>
          </div>
          <div class="rf-segs">${cards}</div>
        </div>
        <div class="rf-dir">
          <div class="rf-card rf-hero">
            <h3>Avanço físico</h3>
            <div class="rf-hero-l"><div class="rf-big">${pc(R.pct, 2)}</div>
              <div class="rf-prev"><p class="rf-prev-t">Previsto em ${fDataC(ate)}</p>
                ${temP6 ? `<div><span>Tendência</span><b>${pc(R.p6, 2)}</b>${desvio(R.pct, R.p6)}</div>` : ""}
                <div><span>Baseline</span><b>${pc(R.bl, 2)}</b>${desvio(R.pct, R.bl)}</div></div></div>
            ${barra(R.pct, R.bl, temP6 ? R.p6 : null, true)}
            <div class="rf-hero-r"><div class="rf-cont"><div><b>${fN(R.acu)}</b> de ${fN(VOLUME_PROJETO)} m³ dragados</div><div><b>${fN(R.resta)}</b> m³ restantes</div></div>
              <div class="rf-mk"><span><i class="g"></i>Realizado</span>${temP6 ? `<span><i class="t"></i>Tendência</span>` : ""}<span><i class="b"></i>Baseline</span></div></div>
          </div>
          <div class="rf-card"><h3>${esc(nomePer)} <small>${fData(de)} a ${fData(ate)}</small></h3>
            <div class="rf-kpis mini q4"><div><b>${fN(R.vol)} <small>m³</small></b><span>dragados</span></div>
              <div><b>${R.cs.length}</b><span>ciclos</span></div>
              <div><b>${fN(R.ritmo)}</b><span>m³/dia${R.prodPrev ? ` · prev. ${fN(R.prodPrev)}` : ""}</span></div>
              <div><b>${R.diasProd}</b><span>dias com produção</span></div></div>
            <div class="rf-graf">${svgBarras(R, de, ate, 472, 104)}</div>
          </div>
          <div class="rf-card"><h3>Ritmo e previsão</h3>
            <div class="rf-kpis mini q4"><div><b>${R.prev ? fData(R.prev) : "—"}</b><span>tendência de término${R.fimBL ? `<br>baseline: ${fData(R.fimBL)}` : ""}</span></div>
              <div><b>${R.cicRest != null ? "~" + fN(R.cicRest) : "—"}</b><span>ciclos restantes</span></div>
              <div><b>${fHr(R.tTot)}</b><span>ciclo completo médio</span></div>
              <div><b>${fHr(R.tCarga)}</b><span>carregamento médio</span></div></div>
          </div>
          <div class="rf-card"><h3>Batimetrias <small>volume acumulado medido</small></h3><div class="rf-bats">${bats}</div></div>
        </div>
      </div>
      <div class="rf-rod">Produção contada no dia do despejo de cada batelão. Volumes corrigidos pelas batimetrias (depois da última, estimados).
        Previsto: ${R.prevFonte === "cronograma" ? `tendência = cronograma atualizado (status ${fData(DS)}); baseline = planejamento original` : "baseline do cronograma (curva em S por atividade, como o P6)"} · ${fN(VOLUME_PROJETO)} m³ previstos.
        Gerado em ${new Date().toLocaleDateString("pt-BR")} às ${new Date().toTimeString().slice(0, 5)}.</div>`;
    // as duas colunas terminam na mesma linha: o cartão do mapa cresce até o fim da coluna da direita
    const esq = $("#relFolha .rf-esq"), dir = $("#relFolha .rf-dir");
    esq.style.height = ""; esq.style.height = Math.max(esq.offsetHeight, dir.offsetHeight) + "px";
    escalar();
  }

  function escalar() {
    const palco = $("#relPalco"), f = $("#relFolha"); if ($("#rel").hidden) return;
    const s = Math.min((palco.clientWidth - 24) / 1600, (palco.clientHeight - 24) / 900);
    f.style.transform = `translate(-50%, -50%) scale(${Math.max(0.15, s)})`;
  }
  function abrir() { $("#rel").hidden = false; document.body.classList.add("relAberto"); render(); }
  function fechar() { $("#rel").hidden = true; document.body.classList.remove("relAberto"); if (location.hash === "#relatorio") history.replaceState(null, "", location.pathname + location.search); }
  window.abrirRelatorio = abrir;

  $("#btnRelatorio")?.addEventListener("click", abrir);
  $("#relFechar").onclick = fechar;
  $("#relImprimir").onclick = () => window.print();
  $("#relPer").onchange = (e) => { REL.per = e.target.value; render(); };
  $("#relVer").onchange = (e) => { REL.ver = e.target.value; render(); };
  $("#relMapa").onchange = (e) => { REL.mapa = e.target.value; render(); };
  ["#relDe", "#relAte"].forEach((s) => $(s).addEventListener("change", () => {
    if (!$("#relDe").value || !$("#relAte").value) return;
    REL.per = "pers"; REL.de = iso2s($("#relDe").value); REL.ate = iso2s($("#relAte").value); render();
  }));
  addEventListener("resize", escalar);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#rel").hidden && !document.querySelector("dialog[open]")) fechar(); });
  if (location.hash === "#relatorio") setTimeout(abrir, 0);
  addEventListener("hashchange", () => { if (location.hash === "#relatorio") abrir(); });
  // dados novos (tempo real): a folha aberta acompanha
  const antes = window.aoAtualizarDados;
  window.aoAtualizarDados = () => { antes?.(); render(); };

  // imagem PNG (html2canvas, baixado na primeira vez)
  const carregar = (src) => new Promise((ok, erro) => { if ([...document.scripts].some((s) => s.src === src)) return ok();
    const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = erro; document.head.appendChild(s); });
  $("#relPng").onclick = async () => {
    const b = $("#relPng"), rotulo = b.innerHTML; b.disabled = true; b.textContent = "Gerando…";
    try {
      if (typeof html2canvas === "undefined") await carregar("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js");
      const c = $("#relFolha").cloneNode(true); c.removeAttribute("id");
      c.style.cssText = "position:fixed;left:0;top:0;transform:none;z-index:-1;box-shadow:none";
      document.body.appendChild(c);
      const canvas = await html2canvas(c, { scale: 2, backgroundColor: "#f5f7fa", logging: false });
      c.remove();
      canvas.toBlob((bl) => { const a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = `relatorio_dragagem_${$("#relAte").value}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png");
    } catch (err) { alert("Não foi possível gerar a imagem (é preciso internet na primeira vez). Use Imprimir / PDF ou uma captura de tela."); }
    b.disabled = false; b.innerHTML = rotulo;
  };
})();
