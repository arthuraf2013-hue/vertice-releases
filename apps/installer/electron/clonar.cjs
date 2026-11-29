// Clonar a configuração para outro computador ou servidor: um arquivo .vertice cifrado com uma senha
// (AES-256-GCM, chave pelo scrypt). Leva as chaves de todos os serviços e a lista de servidores.
const crypto = require('node:crypto');

const MAGIC = 'vertice-config';

function deriveKey(password, salt) {
  return crypto.scryptSync(String(password), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

/** Configuração → texto do arquivo (JSON com o conteúdo cifrado). */
function exportBundle(cfg, password, meta = {}) {
  if (!password || String(password).length < 8) throw new Error('Use uma senha de pelo menos 8 caracteres.');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(password, salt);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(cfg), 'utf8'), c.final()]);
  return JSON.stringify({
    format: MAGIC, v: 1, createdAt: new Date().toISOString(), ...meta,
    salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'),
  }, null, 1);
}

/** Texto do arquivo → configuração. Senha errada ou arquivo alterado = erro. */
function importBundle(text, password) {
  let j;
  try { j = JSON.parse(String(text)); } catch { throw new Error('Este arquivo não é uma configuração do Vértice.'); }
  if (j?.format !== MAGIC || !j.data) throw new Error('Este arquivo não é uma configuração do Vértice.');
  try {
    const key = deriveKey(password, Buffer.from(j.salt, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'base64'));
    d.setAuthTag(Buffer.from(j.tag, 'base64'));
    const out = Buffer.concat([d.update(Buffer.from(j.data, 'base64')), d.final()]).toString('utf8');
    return JSON.parse(out);
  } catch {
    throw new Error('Senha errada (ou o arquivo foi alterado).');
  }
}

/**
 * Junta o que veio no arquivo com o que já existe aqui: a configuração padrão vem do arquivo (campo
 * vazio no arquivo não apaga o daqui); servidores entram pelo id (os daqui com o mesmo id são
 * trocados). O servidor "Este Windows" do outro computador não vem: aqui ele é outro.
 */
function mergeImported(current, incoming) {
  const fill = (a = {}, b = {}) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = fill(a[k] || {}, v);
      else if (v !== '' && v != null) out[k] = v;
    }
    return out;
  };
  const defaults = fill(current.defaults, incoming.defaults);
  const theirs = (incoming.servers || []).filter((s) => s.kind !== 'local');
  const ids = new Set(theirs.map((s) => s.id));
  const servers = [...(current.servers || []).filter((s) => !ids.has(s.id)), ...theirs.map(({ lastResult, ...s }) => s)];
  return { ...current, defaults, servers, importedAt: Date.now() };
}

module.exports = { exportBundle, importBundle, mergeImported };
