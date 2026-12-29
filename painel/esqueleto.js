/* Miolo do esqueleto do Painel (moldura comum em controles/js/esqueleto.js). O painel/iniciar.js substitui tudo quando os
   dados chegam. */
(() => {
  const { cel, entrou, b, kpi, desenhar } = window.ESQ;
  const campos = [129, 129, 384, 146, 77, 70, 70, 139, 170];
  const hero = `<div class="kpi hero" style="min-height:${cel ? 189 : 235}px">${b("35%", 13, "margin-top:3px")}${b("45%", 38, "margin-top:12px")}${b("75%", 11, "margin-top:10px")}${b("85%", 14, "margin-top:14px")}${b("100%", 12, "margin-top:auto;border-radius:6px")}</div>`;
  desenhar(document.getElementById("app"), { rotulo: "Carregando dados da dragagem", titulo: 385, botoes: entrou ? [135, 107, 97, 75] : [97, 75], icones: entrou ? 3 : 2,
    abas: entrou ? [38, 79, 37, 98] : null, barra: 4,
    antes: cel ? b("100%", 42, "border-radius:10px;margin-bottom:10px")
      : `<div class="filters">${campos.map((w) => `<div>${b(40, 9, "margin-top:4px")}${b(w, 30, "margin-top:7px")}</div>`).join("")}</div>`,
    corpo: `<div class="kpis">${hero}${(cel ? [96, 96, 79, 79, 96, 96, 79, 79] : Array(8).fill(111)).map((h) => kpi(h, "kpi")).join("")}</div>
      ${b("80%", 11, `margin:10px 0 ${cel ? 60 : 16}px`)}
      <div class="card"><div class="sk-topo"><div>${b(150, 15)}${b(260, 10, "margin-top:9px")}</div>${b(cel ? "100%" : 430, 31)}</div>
        <div class="sk-mapa">${b("100%", 0, "height:100%")}<div class="sk-lista">${b("70%", 13)}${Array.from({ length: 9 }, () => b("100%", 12, "margin-top:14px")).join("")}</div></div></div>` });
})();
