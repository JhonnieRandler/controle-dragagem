// Confere o que o formulário e a planilha de ciclos recusam (painel/app.js e painel/importar.js).
// Uso: node ferramentas/testar_ciclo.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const ler = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8").replace(/\r/g, "");
const corta = (js, a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return js.slice(i, j); };
const app = ler("painel/app.js"), imp = ler("painel/importar.js"), fb = ler("firebase/dragagem.js");
const datas = corta(fb, "const p2 =", "export const isoSerial").replace(/export /g, "");
const trecho = corta(app, "const HORAS_CIC =", "const NOME_CIC") + corta(app, "const sIso =", "let CIC =") + corta(app, "/** volume da última carga", "function validarCiclo()")
  + corta(imp, "const COLS_IMP =", "// carimbo no modelo") + corta(imp, "const ROT_MODELO =", "$(") + corta(imp, "/** valor da célula de data/hora", '$("#btnLerCiclos")');
const { conferirCiclo, dhCelula, numCelula, isoS, lerPlanilhaCiclos, ROT_MODELO } = new Function(`${datas}; const window = { FB: { minIso, isoMin } }, VOL_CARGA = 1000;
  const fN = (n) => String(n), fData = String, fDH = String, S = { min: isoMin("2026-10-01T00:00") / 1440, dados: { ciclos: [{ n: 90, bat: "TS13", vol: 1200, t: {} }, { n: 119, bat: "TS12", vol: 1000, t: {}, orig: { em: 5000 },
    doc: { numero: 119, batelao: "TS12", quadrantes: "9X", cota: -12, inicio_carga: "2026-12-26T18:08", volume: 1000 } }] } };
  window.MAPA_BASE = { malha: { B1: { bloco: "norte10" }, "9X": { bloco: "norte" }, "3B": { bloco: "sul5" } } }; const lerQuadrantes = (t) => ({ lista: t ? t.split("/") : [], erros: [] });
  const CAMPOS_CIC = ["batelao", "quadrantes", "cota", "cotas", "inicio_carga", "volume"], NOME_CIC = { batelao: "Batelão", cota: "Cota", cotas: "Cota por quadrante", volume: "Volume" };
  const docDoCiclo = (c) => c.doc || { numero: c.n }, linhasDe = (aba) => aba || [], baciaDosQuadrantes = () => "NORTE";
  ${trecho}; return { conferirCiclo, dhCelula, numCelula, isoS, lerPlanilhaCiclos, ROT_MODELO };`)();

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
assert.match(avisos({ batelao: "TS21" }), /TS21 não aparece/);
// prévia da planilha: valor antigo e novo; avisa se o ciclo foi editado no painel depois que o modelo foi baixado
const planilha = (volume, feito) => lerPlanilhaCiclos({ SheetNames: ["Ciclos"], Sheets: { Ciclos: [["Ciclo", "Volume (m³)"], [119, volume]], "Como preencher": feito == null ? [] : [[ROT_MODELO, feito]] } })[0];
assert.deepEqual(planilha(1200, 5000).mudou, [["Volume", "1000", "1200"]]); assert.equal(planilha(1200, 5000).velho, false);
assert.equal(planilha(1200, 4000).velho, true); assert.match(planilha(1200, 4000).avisos.join(), /desfazer/);
assert.equal(planilha(1000, 4000).velho, false); assert.equal(planilha(1200, null).velho, false);   // nada mudou; modelo antigo, sem carimbo
// platôs de cotas diferentes: a cota de cada quadrante é conferida com a do platô dele
assert.equal(avisos({ quadrantes: "9X/B1", cotas: "9X: -12 / B1: -10" }), ""); assert.equal(erros({ quadrantes: "9X/B1", cotas: "9X: 12 / B1: -10" }), 1);
assert.match(avisos({ quadrantes: "9X/B1", cotas: "9X: -12 / B1: -12" }), /platô: B1 é do platô -10 e está com -12$/);
const misto = (quad, cotas, cota) => lerPlanilhaCiclos({ SheetNames: ["Ciclos"], Sheets: { Ciclos: [["Ciclo", "Quadrantes", "Cota por quadrante", "Cota (m)"], [119, quad, cotas, cota]] } })[0];
assert.deepEqual([misto("9X/B1", "B1:-10,5/9X: -12").doc.cotas, misto("9X/B1", "B1:-10/9X: -12").doc.cota], ["9X: -12 / B1: -10,5", -12]);
assert.match(misto("9X/B1", "9X: -12").erros.join(), /falta B1/); assert.match(misto("9X/B1", "B1 -10").erros.join(), /não reconhecido/);
assert.match(misto("9X/B1", null).avisos.join(), /preencha/); assert.equal(misto("B1/3B", "B1: -10 / 3B: -12").doc.cotas, null);
console.log("ok");
