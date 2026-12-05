import { toCsv } from '@vertice/shared';

/** Baixa uma planilha CSV (abre no Excel com acentos). columns: [{ label, value: campo | (linha) => valor }]. */
export function downloadCsv(name, rows, columns) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Copia um texto para a área de transferência. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}
