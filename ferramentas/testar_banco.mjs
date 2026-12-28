// Confere salvar e excluir ciclo (firebase/dragagem.js) com um Firestore de mentira: histórico, total e recusa de conflito.
// Uso: node ferramentas/testar_banco.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
globalThis.banco = new Map(); globalThis.hist = [];
const falso = `
const ref = (...p) => ({ path: p.filter((x) => typeof x === "string").join("/") });
export const doc = (a, ...p) => ref(a?.path, ...p), collection = doc;
const junta = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === "object" && !b[k].toMillis ? junta(o[k], b[k]) : b[k]; return o; };
export const runTransaction = async (db, fn) => { const ops = [];
  const r = await fn({ get: async (x) => ({ exists: () => banco.has(x.path), data: () => banco.get(x.path) }), delete: (x) => ops.push(() => banco.delete(x.path)),
    set: (x, d, o) => ops.push(() => (x.path.endsWith("publicacoes") ? hist.push(d) : banco.set(x.path, o?.merge ? junta(banco.get(x.path), d) : d))) });
  ops.forEach((f) => f()); return r; };
let hora = 0; export const serverTimestamp = () => { const t = ++hora; return { toMillis: () => t }; };
const nada = () => null; export const getApps = () => [];
export { nada as getDoc, nada as getDocs, nada as setDoc, nada as addDoc, nada as query, nada as orderBy, nada as writeBatch, nada as onSnapshot, nada as snapshotEqual,
  nada as initializeFirestore, nada as getFirestore, nada as initializeApp };`;
registerHooks({
  resolve: (e, c, prox) => (e.startsWith("https://www.gstatic.com/") ? { url: "data:text/javascript," + encodeURIComponent(falso), shortCircuit: true } : prox(e, c)),
  load: (u, c, prox) => (/\/firebase\/[\w-]+\.js$/.test(u) ? prox(u, { ...c, format: "module" }) : prox(u, c)),
});
const el = { style: {}, setAttribute() {} };
Object.assign(globalThis, { document: { getElementById: () => el }, location: { pathname: "/" }, addEventListener() {}, window: globalThis });
const { salvarCiclo, excluirCiclo } = await import("../firebase/dragagem.js");

const R = "controles/dragagem", total = () => banco.get(R).ciclos.total, em = () => banco.get(R + "/ciclos/0121").editado_em.toMillis();
banco.set(R, { ciclos: { total: 120 } });
const c = { numero: 121, batelao: "TS12", cota: -12, volume: null, notas: ["x"] };
await salvarCiclo(c, ["novo ciclo"], { novo: true });
assert.equal(total(), 121); assert.equal(hist[0].antes, null); assert.equal(hist[0].depois.batelao, "TS12");
const velho = em();
await salvarCiclo({ ...c, volume: 1000 }, ["Volume"], { em: velho });
assert.deepEqual([hist[1].antes, hist[1].depois, total()], [{ volume: null }, { volume: 1000 }, 121]);
await assert.rejects(excluirCiclo(121, { em: velho }), /outra pessoa alterou/);          // mudou depois de aberto
assert.equal(total(), 121);
await excluirCiclo(121, { em: em() });
assert.equal(banco.has(R + "/ciclos/0121"), false); assert.equal(total(), 120); assert.equal(hist[2].antes.volume, 1000);
await assert.rejects(excluirCiclo(121, {}), /já não existe/);
console.log("ok");
