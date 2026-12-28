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
const { conferirCiclo, dhCelula, numCelula, isoS } = new Function(`${datas}; const window = { FB: { minIso, isoMin } }, VOL_CARGA = 1000;
  const fN = (n) => String(n), fData = String, fDH = String, S = { min: isoMin("2026-10-01T00:00") / 1440, dados: { ciclos: [{ n: 90, vol: 1200, t: {} }, { n: 119, vol: 1000, t: {} }] } };
  window.MAPA_BASE = { malha: { B1: { bloco: "norte10" }, "9X": { bloco: "norte" } } }; const lerQuadrantes = (t) => ({ lista: t ? t.split("/") : [] });
  ${trecho}; return { conferirCiclo, dhCelula, numCelula, isoS };`)();

const ontem = (h) => new Date(Date.now() - 864e5).toISOString().slice(0, 11) + h;
const base = { numero: 121, batelao: "TS12", inicio_carga: ontem("06:00"), cota: -12, volume: 1000 };
const erros = (m) => conferirCiclo({ ...base, ...m }).erros.length;
assert.equal(erros({}), 0);
assert.equal(erros({ inicio_carga: `${new Date().getFullYear() + 1}-12-28T06:00` }), 1);    // ano trocado
assert.equal(erros({ inicio_carga: "1899-12-30T06:00" }), 1);                             // célula só com a hora
assert.equal(erros({ cota: 12 }), 1); assert.equal(erros({ cota: -105 }), 1); assert.equal(erros({ volume: -5 }), 1);
assert.equal(erros({ retorno: ontem("09:00") }), 1);                                      // retorno sem as etapas do meio
assert.equal(conferirCiclo({ ...base, volume: 10000 }).avisos.length, 1);
// cota diferente do platô da área; batelão que ainda não voltou, ou que já saiu de novo
const avisos = (m, outros = []) => conferirCiclo({ ...base, ...m }, outros).avisos.join("; ");
assert.match(avisos({ quadrantes: "B1" }), /B1 é do platô -10/); assert.equal(avisos({ quadrantes: "B1", cota: -10 }), ""); assert.equal(avisos({ quadrantes: "9X" }), "");
const viagem = { fim_carga: ontem("07:00"), saida: ontem("08:00"), despejo: ontem("09:00"), retorno: ontem("10:00") };
assert.match(avisos({}, [{ n: 119, bat: "TS12", ini: 0, ret: isoS(ontem("06:30")) }]), /só voltou do ciclo 119/);
assert.equal(avisos({}, [{ n: 119, bat: "TS13", ini: 0, ret: isoS(ontem("06:30")) }]), "");
assert.match(avisos(viagem, [{ n: 122, bat: "TS12", ini: isoS(ontem("09:30")), ret: null }]), /já tinha começado o ciclo 122/);
assert.deepEqual([numCelula("-10.5", "cota"), numCelula("-10,5", "cota"), numCelula("1.200", "volume"), numCelula("1000.5", "volume")], [-10.5, -10.5, 1200, 1000.5]);
assert.equal(dhCelula("28/12/2026 06:00"), "2026-12-28T06:00");
assert.throws(() => dhCelula("28/13/2026 06:00"), /não existe/);
console.log("ok");
