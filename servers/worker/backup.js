// Cópia diária das mídias para outro lugar (outro disco, pasta sincronizada). Sem rede nem Firebase: testada em backup.test.js.
import fsp from 'node:fs/promises';
import path from 'node:path';

const HHMM = /^(\d{1,2}):(\d{2})$/;

/** Lê as configurações do backup do ambiente. destino "desligado" (ou "off") desliga. */
export function backupConfig(env = {}, { root = 'C:/Vertice', platform = 'windows' } = {}) {
  const raw = String(env.BACKUP_DESTINO ?? '').trim();
  const off = /^(desligado|off|nao|não|0)$/i.test(raw);
  const padrao = platform === 'windows' ? path.posix.join(root.replace(/\\/g, '/'), 'backup/midias') : '/var/backups/vertice/midias';
  const m = HHMM.exec(String(env.BACKUP_HORA || '').trim());
  const hora = m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '03:30';
  return { ligado: !off, destino: off ? '' : (raw || padrao), hora, padrao: !raw };
}

/** Já passou da hora de hoje e ainda não rodou hoje? (hoje = "2026-11-29", agora = "03:41") */
export function backupDevido({ hora, agora, hoje, ultimoDia }) {
  return !!hora && agora >= hora && ultimoDia !== hoje;
}

/** O destino não pode ficar dentro da origem (cópia sem fim) nem ser a própria origem. */
export function destinoSeguro(origem, destino) {
  const n = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  const o = n(origem), d = n(destino);
  return !!d && d !== o && !d.startsWith(`${o}/`);
}

async function* walk(dir) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

/**
 * Copia só o que é novo ou mudou (tamanho ou data). Nunca apaga nada no destino:
 * mídia removida por engano continua no backup. Arquivo com erro não para o resto.
 */
export async function copiarIncremental(origem, destino) {
  const r = { copiados: 0, bytes: 0, iguais: 0, erros: [] };
  await fsp.mkdir(destino, { recursive: true });
  for await (const f of walk(origem)) {
    const rel = path.relative(origem, f);
    const alvo = path.join(destino, rel);
    try {
      const a = await fsp.stat(f);
      const b = await fsp.stat(alvo).catch(() => null);
      if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs - 2000) { r.iguais++; continue; }
      await fsp.mkdir(path.dirname(alvo), { recursive: true });
      const tmp = `${alvo}.parte`;
      await fsp.copyFile(f, tmp);
      await fsp.utimes(tmp, a.atime, a.mtime);
      await fsp.rename(tmp, alvo);
      r.copiados++; r.bytes += a.size;
    } catch (e) {
      r.erros.push(`${rel}: ${e.code || e.message}`);
    }
  }
  return r;
}
