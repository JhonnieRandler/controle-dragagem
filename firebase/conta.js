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
  sendEmailVerification, sendPasswordResetEmail, signOut, applyActionCode, verifyPasswordResetCode, confirmPasswordReset,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, serverTimestamp,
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

/** {papel, nome} do usuário logado. O dono do projeto (definido só nas regras) cria o próprio acesso de
    admin na primeira entrada; para os demais essa tentativa é recusada pelas regras e o papel fica vazio. */
async function acessoDe(u) {
  try { const d = await getDoc(refAcesso(u.email)); if (d.exists()) return { papel: d.data().papel || null, nome: d.data().nome || null }; }
  catch (e) { /* sem permissão de ler: trata como sem acesso */ }
  try { await setDoc(refAcesso(u.email), { papel: "admin", nome: u.displayName || null, por: norm(u.email), em: serverTimestamp() }); return { papel: "admin", nome: null }; }
  catch (e) { return { papel: null, nome: null }; }
}

/** Relê o usuário no servidor; se o e-mail acabou de ser confirmado, renova o token de login — as regras
    do Firestore leem a confirmação do token, e o token antigo (válido por até 1 h) ainda diria "não confirmado". */
export async function atualizarConfirmacao() {
  const u = auth.currentUser || (await usuarioAtual());
  if (!u) return false;
  await u.reload().catch(() => {});
  if (!u.emailVerified) return false;
  const t = await u.getIdTokenResult();
  if (!t.claims.email_verified) await u.getIdToken(true);
  return true;
}

/** {email, papel, nome, verificado} da sessão atual (email null = ninguém logado). */
export async function sessao() {
  const u = await usuarioAtual();
  if (!u) return { email: null, papel: null, nome: null, verificado: false };
  const email = norm(u.email);
  if (!(await atualizarConfirmacao())) return { email, papel: null, nome: null, verificado: false };
  definirAutor(email);
  return { email, ...(await acessoDe(u)), verificado: true };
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

/** Troca o próprio nome na lista de acessos (as regras só deixam mudar nome, por e em). */
export async function salvarMeuNome(nome) {
  const email = norm(auth.currentUser?.email);
  await updateDoc(refAcesso(email), { nome: String(nome || "").trim().slice(0, 80) || null, por: email, em: serverTimestamp() });
}

/* ---------- links dos e-mails (confirmar e-mail / nova senha) abertos no próprio painel ----------
   Com a "URL de ação personalizada" do console apontando para o painel, o link do e-mail vem para
   cá em vez de otws-csd.firebaseapp.com (que a rede da empresa pode bloquear). */
export const confirmarEmailComCodigo = (codigo) => applyActionCode(auth, codigo);
export const emailDoCodigoDeSenha = (codigo) => verifyPasswordResetCode(auth, codigo);
export const definirNovaSenha = (codigo, senha) => confirmPasswordReset(auth, codigo, senha);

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
