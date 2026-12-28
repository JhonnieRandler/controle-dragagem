// Confere a ligação quadrante -> bacia -> atividade do cronograma (painel/app.js) com o mapa do site.
// As atividades são inventadas, menos a A1260, que o código liga à -10 Norte. Uso: node ferramentas/testar_quadrantes.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const ler = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8").replace(/\r/g, "");
const app = ler("painel/app.js"), corta = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return app.slice(i, j); };
const at = (id, bloco) => ({ id, bloco, tipo: "dragagem", nome: "Dragagem " + id });
const window = { CRONOGRAMA: { atividades: [at("S14", "sul"), at("S5", "sul5"), at("N15", "norte"), at("A1260")] } };
new Function("window", ler("mapa_base.js"))(window);
const S = { dados: { ciclos: [] } };
const { baciaQ, zonaDe, baciaAtv, execPorAtividade } = new Function("window", "MAPA_BASE", "S", "refData", "volDe",
  `${corta("const baciaQ =", "function pesoBacias")}${corta("const cronAtual =", "function ATV_BL()")}${corta("function execPorAtividade()", "const somaAte")}
  return { baciaQ, zonaDe, baciaAtv, execPorAtividade };`)(window, window.MAPA_BASE, S, (c) => c.dia, (c) => c.vol);

const caso = (q, bacia, atividade) => assert.deepEqual([baciaQ(q), zonaDe(q)], [bacia, atividade], q);
caso("B5", "NORTE", "A1260"); caso("5B", "SUL", "S14");            // B5 e 5B são áreas diferentes
caso("T18", "NORTE", "A1260"); caso("T19", "SUL", "S5");
caso("N87", "NORTE", "N15"); caso("N88", "SUL", "S14"); caso("9X", "NORTE", "N15"); caso("1C", "SUL", "S5");
caso("29N", null, null);                                          // não existe no mapa

// todo quadrante cai numa atividade, da mesma bacia dele; bacia pelo bloco quando o nome não diz
const atv = new Map(window.CRONOGRAMA.atividades.map((a) => [a.id, a])), todos = Object.keys(window.MAPA_BASE.malha);
for (const q of todos) assert.equal(baciaAtv(atv.get(zonaDe(q))), baciaQ(q), q);
assert.equal(baciaAtv({ nome: "Bacia Sul", bloco: "norte" }), "SUL");

// a soma por atividade é o volume total: nada se perde no rateio
S.dados.ciclos = todos.map((q, i) => ({ dia: i, vol: 1000, quads: [q, "B5"] })).concat({ dia: 1, vol: 500, quads: [] }, { dia: null, vol: 1, quads: ["B5"] });
const exec = execPorAtividade(), soma = (m) => [...m.values()].reduce((s, v) => s + v, 0);
assert.ok(Math.abs([...exec.values()].reduce((s, m) => s + soma(m), 0) - (todos.length * 1000 + 500)) < 1e-6);
assert.equal(soma(exec.get("sem")), 500);
console.log("ok");
