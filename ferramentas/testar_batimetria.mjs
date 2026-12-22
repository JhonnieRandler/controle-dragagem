// Confere o fator de ajuste da batimetria (painel/app.js). Uso: node ferramentas/testar_batimetria.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// app.js é um script de página: aproveita só o trecho do cálculo
const js = readFileSync(new URL("../painel/app.js", import.meta.url), "utf8");
const trecho = js.slice(js.indexOf("let BAT = null;"), js.indexOf("/* ============ Estado"));
const { S, aplicar } = new Function("window", `const S = {}; ${trecho}; return { S, aplicar: (l) => { BAT = l; aplicarBatimetrias(); } };`)({});

const ciclo = (ini, vol = 1200) => ({ vol, volAj: null, t: { ini, fim: ini + 0.2 } });
const usar = (ciclos, bats) => { S.dados = { ciclos, cfg: {} }; aplicar(bats); return ciclos.map((c) => c.fator); };
const perto = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => (x == null ? x === b[i] : Math.abs(x - b[i]) < 1e-9)), `${a} ≠ ${b}`);

// um fator por período; o dia da batimetria já é do período seguinte; depois da última vale o acumulado
const dias = [100, 109.9, 110, 119, 120, 130];
perto(usar(dias.map((d) => ciclo(d)), [{ data: 110, volume: 2160, tipo: "acumulado" }, { data: 120, volume: 4080, tipo: "acumulado" }]),
  [0.9, 0.9, 0.8, 0.8, 0.85, 0.85]);
// o mesmo resultado lançado por período e fora de ordem
perto(usar(dias.map((d) => ciclo(d)), [{ data: 120, volume: 1920, tipo: "periodo" }, { data: 110, volume: 2160, tipo: "periodo" }]),
  [0.9, 0.9, 0.8, 0.8, 0.85, 0.85]);
// ciclo sem volume não entra; período sem ciclos não inventa fator e fica fora do acumulado
perto(usar([ciclo(100), ciclo(101, null), ciclo(125)], [{ data: 110, volume: 600, tipo: "periodo" }, { data: 120, volume: 500, tipo: "periodo" }]), [0.5, null, 0.5]);
// o volume ajustado soma o que a batimetria mediu
const cs = dias.slice(0, 4).map((d) => ciclo(d)); usar(cs, [{ data: 120, volume: 4000, tipo: "acumulado" }]);
assert.ok(Math.abs(cs.reduce((s, c) => s + c.volAj, 0) - 4000) < 1e-6);
console.log("ok");
