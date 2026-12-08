// Base das páginas públicas novas (roleta, sorteio, visita): Firebase anônimo, troca de telas
// (form / done / closed) e leitura do documento público da empresa.
import './comentar.css';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore/lite';

const env = import.meta.env;
const config = { apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID };
export const params = new URLSearchParams(location.search);
export const demo = params.has('demo') || !config.apiKey;
export const SERVER = String(env.VITE_MEDIA_SERVER_URL || '').replace(/\/$/, '');
export const $ = (s) => document.querySelector(s);
export const show = (name) => document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== name; });
export const validId = (s) => /^[\w-]{1,64}$/.test(s || '');

let fb = null;
export const firebase = () => {
  if (!fb) { const app = initializeApp(config); fb = { auth: getAuth(app), db: getFirestore(app) }; }
  return fb;
};
export async function user() {
  const { auth } = firebase();
  return auth.currentUser || (await signInAnonymously(auth)).user;
}

export function closed(text, title) {
  if (title) $('[data-closed-title]').textContent = title;
  $('[data-closed-text]').textContent = text || '';
  show('closed');
}

export function fail(text) {
  const e = $('[data-error]');
  e.textContent = text;
  e.hidden = false;
}

/** Lê companies/{cid}/{col}/{id} (documento público). */
export async function readPublic(cid, col, id) {
  const snap = await getDoc(doc(firebase().db, 'companies', cid, col, id));
  return snap.exists() ? snap.data() : null;
}

export async function writeDoc(path, data) {
  await setDoc(doc(firebase().db, ...path), { ...data, at: serverTimestamp() });
}

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
