/* Login com o Google (Firebase Authentication) e lista de acessos (coleção acessos/{e-mail}).

   acessos/{email em minúsculas}  { papel, nome, por, em }
     papel: "admin"      edita, vê tudo e decide quem tem acesso (aba Acessos)
            "editor"     edita e vê tudo
            "cronograma" vê o Painel e a aba Cronograma
   Sem documento = só o Painel, como quem não entrou.

   O login usa o botão oficial do Google (Google Identity Services, accounts.google.com): ele entrega
   um token de identidade que o Firebase aceita direto (signInWithCredential). Nada passa por
   otws-csd.firebaseapp.com — domínio que a rede da empresa bloqueia — e não há senha nem e-mail de
   confirmação: a conta Google já vem com o e-mail verificado.

   Isto só decide o que a página MOSTRA. Quem impede leitura e gravação de verdade são as regras do
   Firestore (firestore.rules), que conferem o login e o papel no servidor. */
import { app, db } from "./firebase-init.js";
import { definirAutor } from "./controles.js";
import {
  getAuth, onAuthStateChanged, signInWithCredential, GoogleAuthProvider, signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

/** ID do cliente OAuth "Web client (auto created by Google Service)" do projeto otws-csd (público).
    Origens autorizadas no Google Cloud › Google Auth Platform › Clientes. */
export const GOOGLE_CLIENT_ID = "1052837386070-79vm8rdhmf1hadcul1jaqo8rob23ldu4.apps.googleusercontent.com";

export const auth = getAuth(app);
auth.languageCode = "pt-BR";

export const PAPEIS = {
  admin: "Administrador (edita, vê tudo e gerencia acessos)",
  editor: "Edita e vê tudo",
  cronograma: "Vê o cronograma",
};
const norm = (e) => String(e || "").trim().toLowerCase();
const refAcesso = (email) => doc(db, "acessos", norm(email));

/** Usuário já logado neste navegador (o Firebase guarda a sessão), ou null. */
export const usuarioAtual = () => new Promise((ok) => { const fim = onAuthStateChanged(auth, (u) => { fim(); ok(u); }); });

/** {papel, nome} do usuário logado (sem documento ou sem permissão = sem acesso). */
async function acessoDe(u) {
  try { const d = await getDoc(refAcesso(u.email)); if (d.exists()) return { papel: d.data().papel || null, nome: d.data().nome || null }; }
  catch (e) { /* sem permissão de ler: trata como sem acesso */ }
  return { papel: null, nome: null };
}

/** {email, papel, nome, foto} da sessão atual (email null = ninguém logado). */
export async function sessao() {
  const u = await usuarioAtual();
  if (!u) return { email: null, papel: null, nome: null, foto: null };
  const email = norm(u.email);
  definirAutor(email);
  return { email, foto: u.photoURL || null, ...(await acessoDe(u)), nomeGoogle: u.displayName || null };
}

/** Entra no Firebase com o token de identidade devolvido pelo botão do Google. */
export const entrarComGoogle = (idToken) => signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
export const sair = () => signOut(auth);

/** Troca o próprio nome na lista de acessos (as regras só deixam mudar nome, por e em). */
export async function salvarMeuNome(nome) {
  const email = norm(auth.currentUser?.email);
  await updateDoc(refAcesso(email), { nome: String(nome || "").trim().slice(0, 80) || null, por: email, em: serverTimestamp() });
}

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
