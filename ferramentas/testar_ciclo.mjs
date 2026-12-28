// Confere o que o formulário e a planilha de ciclos recusam (painel/app.js e painel/importar.js).
// Uso: node ferramentas/testar_ciclo.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const ler = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8").replace(/\r/g, "");
const corta = (js, a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return js.slice(i, j); };
const app = ler("painel/app.js"), imp = ler("painel/importar.js"), fb = ler("firebase/dragagem.js");
const datas = corta(fb, "const p2 =", "export const isoSerial").replace(/export /g, "");
const trecho = corta(app, "const HORAS_CIC =", "const NOME_CIC") + corta(app, "const sIso =", "let CIC =") + corta(app, "/** volume da última carga", "function validarCiclo()")
  + corta(imp, "function dhCelula", "/** lê a planilha");
const { conferirCiclo, dhCelula, numCelula } = new Function(`${datas}; const window = { FB: { minIso, isoMin } }, VOL_CARGA = 1000;
  const fN = (n) => String(n), fData = String, fDH = String, S = { min: isoMin("2026-10-01T00:00") / 1440, dados: { ciclos: [{ n: 90, vol: 1200 }, { n: 119, vol: 1000 }] } };
  ${trecho}; return { conferirCiclo, dhCelula, numCelula };`)();

const ontem = (h) => new Date(Date.now() - 864e5).toISOString().slice(0, 11) + h;
const base = { numero: 121, batelao: "TS12", inicio_carga: ontem("06:00"), cota: -12, volume: 1000 };
const erros = (m) => conferirCiclo({ ...base, ...m }).erros.length;
assert.equal(erros({}), 0);
assert.equal(erros({ inicio_carga: `${new Date().getFullYear() + 1}-12-28T06:00` }), 1);    // ano trocado
assert.equal(erros({ inicio_carga: "1899-12-30T06:00" }), 1);                             // célula só com a hora
assert.equal(erros({ cota: 12 }), 1); assert.equal(erros({ cota: -105 }), 1); assert.equal(erros({ volume: -5 }), 1);
assert.equal(erros({ retorno: ontem("09:00") }), 1);                                      // retorno sem as etapas do meio
assert.equal(conferirCiclo({ ...base, volume: 10000 }).avisos.length, 1);
assert.deepEqual([numCelula("-10.5", "cota"), numCelula("-10,5", "cota"), numCelula("1.200", "volume"), numCelula("1000.5", "volume")], [-10.5, -10.5, 1200, 1000.5]);
assert.equal(dhCelula("28/12/2026 06:00"), "2026-12-28T06:00");
assert.throws(() => dhCelula("28/13/2026 06:00"), /não existe/);
console.log("ok");
