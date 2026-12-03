/* Login (Firebase Authentication, e-mail e senha) e lista de acessos (coleção acessos/{e-mail}).

   acessos/{email em minúsculas}  { papel, nome, por, em }
     papel: "admin"      edita, vê tudo e decide quem tem acesso (aba Acessos)
            "editor"     edita e vê tudo
            "cronograma" vê o Painel e a aba Cronograma
   Sem documento = só o Painel, como quem não entrou.

   Isto só decide o que a página MOSTRA. Quem impede leitura e gravação de verdade são as regras do
   Firestore (firestore.rules), que conferem o login e o papel no servidor — mexer no HTML pelo
   "inspecionar" não dá acesso a nada. As regras exigem e-mail confirmado. */
import { app, db } from "./firebase-init.js";
import { definirAutor } from "./controles.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  doc, getDoc, getDocs, setDoc, deleteDoc, collection, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const auth = getAuth(app);
auth.languageCode = "pt-BR";                       // e-mails de confirmação/troca de senha em português

export const PAPEIS = {
  admin: "Administrador (edita, vê tudo e gerencia acessos)",
  editor: "Edita e vê tudo",
  cronograma: "Vê o cronograma",
};
const norm = (e) => String(e || "").trim().toLowerCase();
const refAcesso = (email) => doc(db, "acessos", norm(email));

/** Usuário já logado neste navegador (o Firebase guarda a sessão), ou null. */
export const usuarioAtual = () => new Promise((ok) => { const fim = onAuthStateChanged(auth, (u) => { fim(); ok(u); }); });

/** Papel do usuário logado. O dono do projeto (definido só nas regras) cria o próprio acesso de admin
    na primeira entrada; para os demais essa tentativa é recusada pelas regras e o papel fica vazio. */
async function papelDe(u) {
  try { const d = await getDoc(refAcesso(u.email)); if (d.exists()) return d.data().papel || null; }
  catch (e) { /* sem permissão de ler: trata como sem acesso */ }
  try { await setDoc(refAcesso(u.email), { papel: "admin", nome: u.displayName || null, por: norm(u.email), em: serverTimestamp() }); return "admin"; }
  catch (e) { return null; }
}

/** {email, papel, verificado} da sessão atual (email null = ninguém logado). */
export async function sessao() {
  const u = await usuarioAtual();
  if (!u) return { email: null, papel: null, verificado: false };
  await u.reload().catch(() => {});                       // pega a confirmação do e-mail feita em outra aba
  const email = norm(u.email);
  if (!u.emailVerified) return { email, papel: null, verificado: false };
  definirAutor(email);
  return { email, papel: await papelDe(u), verificado: true };
}

export const entrar = (email, senha) => signInWithEmailAndPassword(auth, norm(email), senha);
export async function criarConta(email, senha) {
  const r = await createUserWithEmailAndPassword(auth, norm(email), senha);
  await sendEmailVerification(r.user);
  return r.user;
}
export const reenviarConfirmacao = () => auth.currentUser && sendEmailVerification(auth.currentUser);
export const trocarSenha = (email) => sendPasswordResetEmail(auth, norm(email));
export const sair = () => signOut(auth);

/* ---------- gestão de acessos (só admin; as regras recusam os demais) ---------- */
export async function listarAcessos() {
  return (await getDocs(collection(db, "acessos"))).docs.map((d) => ({ email: d.id, ...d.data() }))
    .sort((a, b) => a.email.localeCompare(b.email));
}
export async function salvarAcesso(email, papel, nome) {
  if (!PAPEIS[papel]) throw new Error("papel inválido");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(norm(email))) throw new Error("e-mail inválido");
  await setDoc(refAcesso(email), { papel, nome: nome || null, por: norm(auth.currentUser?.email), em: serverTimestamp() });
}
export const removerAcesso = (email) => deleteDoc(refAcesso(email));
