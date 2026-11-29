/**
 * PASTAS DA BIBLIOTECA DE MÍDIAS: só organização no painel (a TV não usa). Cada mídia tem no máximo
 * uma pasta (media.folderId); sem pasta = "Sem pasta". Pastas em companies/{id}/mediaFolders/{id}:
 * { name, color, order }.
 */
import { BUSINESS_PROFILES } from './perfil.js';

export const FOLDER_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#64748b'];

/** Pastas sugeridas: as do ramo (pelos blocos do kit) e as de uso geral. */
export function suggestedFolders(segment) {
  const p = BUSINESS_PROFILES[segment];
  const real = p?.like ? BUSINESS_PROFILES[p.like] : p;
  const fromProfile = (real?.blocks || []).map((b) => b.name);
  const base = ['Promoções', 'Institucional', 'Avisos', 'Datas comemorativas', 'Recebidas pelo WhatsApp'];
  const seen = new Set();
  return [...fromProfile, ...base].filter((n) => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 9).map((name, i) => ({ name, color: FOLDER_COLORS[i % FOLDER_COLORS.length] }));
}

/** Quantas mídias em cada pasta (e sem pasta), ignorando pastas apagadas. */
export function folderCounts(media = [], folders = []) {
  const ids = new Set(folders.map((f) => f.id));
  const out = { all: media.length, none: 0 };
  for (const f of folders) out[f.id] = 0;
  for (const m of media) {
    if (m.folderId && ids.has(m.folderId)) out[m.folderId] += 1;
    else out.none += 1;
  }
  return out;
}

/** Mídias de uma pasta: "all", "none" ou o id. Pasta que não existe mais conta como sem pasta. */
export function inFolder(media = [], folder, folders = []) {
  if (!folder || folder === 'all') return media;
  const ids = new Set(folders.map((f) => f.id));
  if (folder === 'none') return media.filter((m) => !m.folderId || !ids.has(m.folderId));
  return media.filter((m) => m.folderId === folder);
}

/** Nome livre para pasta nova (sem repetir). */
export function folderName(name, folders = []) {
  const base = String(name || '').trim().slice(0, 40) || 'Nova pasta';
  const taken = new Set(folders.map((f) => f.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) { const n = `${base.slice(0, 36)} ${i}`; if (!taken.has(n.toLowerCase())) return n; }
}
