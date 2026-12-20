/* Skeleton loader: desenha o "esqueleto" do painel enquanto os dados do Firebase carregam.
   Roda de forma síncrona logo após <div id="app">, então aparece no primeiro quadro, já no tema salvo.
   O painel/iniciar.js substitui tudo quando os dados chegam. */
(function () {
  const b = (w, h, extra = "") => `<span class="sk" style="width:${w};height:${h}px;${extra}"></span>`;
  const kpi = (hero) => `<div class="kpi sk-kpi${hero ? " hero" : ""}">${b("45%", 11)}${b(hero ? "55%" : "70%", hero ? 46 : 26, "margin-top:10px")}`
    + (hero ? `${b("100%", 10, "margin-top:auto")}${b("80%", 11, "margin-top:10px")}${b("60%", 11, "margin-top:6px")}` : b("85%", 10, "margin-top:10px")) + `</div>`;
  const grafico = () => `<div class="card">${b("40%", 14)}${b("60%", 10, "margin-top:8px")}<div class="sk-barras">`
    + [62, 80, 45, 90, 70, 55, 85, 40, 75, 66, 50, 88].map((h) => `<span class="sk" style="height:${h}%"></span>`).join("") + `</div></div>`;
  document.getElementById("app").innerHTML = `
  <div class="esqueleto" aria-busy="true" aria-label="Carregando dados do painel">
    <header>
      <div style="flex:1;min-width:220px;display:flex;gap:12px;align-items:center">${b("40px", 40, "border-radius:10px;flex:none")}<div style="flex:1">${b("min(420px,80%)", 18)}${b("min(300px,60%)", 10, "margin-top:8px")}</div></div>
      <div style="display:flex;gap:8px">${b("86px", 30)}${b("60px", 30)}</div>
    </header>
    <main>
      <div class="filtros-btn sk-fbtn">${b("60%", 14)}</div>
      <section class="filters sk-filtros">${[70, 70, 260, 150, 90, 90, 90, 130, 170].map((w) => `<div>${b("40px", 9)}${b(w + "px", 28, "margin-top:6px;max-width:100%")}</div>`).join("")}</section>
      <section class="kpis">${kpi(true)}${Array.from({ length: 8 }, () => kpi(false)).join("")}</section>
      <section class="card" style="margin-bottom:14px">
        ${b("180px", 15)}${b("300px", 10, "margin-top:8px;max-width:70%")}
        <div class="sk-mapa">${b("100%", 0, "height:100%")}<div class="sk-lista">${b("70%", 13)}${Array.from({ length: 7 }, () => b("100%", 12, "margin-top:12px")).join("")}</div></div>
      </section>
      <section class="grid2">${grafico()}${grafico()}</section>
      <p class="sk-texto">Carregando dados…</p>
    </main>
  </div>`;
})();
