// Firestore pela API REST com a conta de serviço (sem o firebase-admin dentro do .exe).
// Lê as instalações que os agentes reportam (platformServers), grava a configuração central
// (platformConfig/servers) e manda comandos para um servidor ("Atualizar agora").
const crypto = require('node:crypto');

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** JWT assinado com a chave da conta de serviço (RS256). */
function signJwt(sa, now = Math.floor(Date.now() / 1000)) {
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({
    iss: sa.client_email, sub: sa.client_email, aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/datastore', iat: now, exp: now + 3600,
  }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(sa.private_key);
  return `${head}.${body}.${b64u(sig)}`;
}

/** Valor JS → valor do Firestore REST. */
function toFs(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
}
/** Valor do Firestore REST → JS (data vira milissegundos). */
function fromFs(v) {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)]));
  return null;
}

function createFirestore(serviceAccountJson, { fetchImpl = fetch } = {}) {
  const sa = JSON.parse(serviceAccountJson);
  const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
  let token = null;
  let until = 0;
  async function auth() {
    if (token && Date.now() < until) return token;
    const res = await fetchImpl(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(sa) }),
    });
    if (!res.ok) throw new Error(`Login do Firebase recusado (${res.status}). Confira a conta de serviço.`);
    const j = await res.json();
    token = j.access_token;
    until = Date.now() + (j.expires_in - 120) * 1000;
    return token;
  }
  async function call(path, init = {}) {
    const res = await fetchImpl(`${base}/${path}`, { ...init, headers: { Authorization: `Bearer ${await auth()}`, 'content-type': 'application/json', ...(init.headers || {}) } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore respondeu ${res.status}: ${(await res.text()).slice(0, 160)}`);
    return res.json();
  }
  const docData = (d) => (d ? { id: d.name.split('/').pop(), ...fromFs({ mapValue: { fields: d.fields || {} } }) } : null);
  return {
    projectId: sa.project_id,
    clientEmail: sa.client_email,
    async list(col) {
      const out = [];
      let page = '';
      do {
        const j = await call(`${col}?pageSize=300${page ? `&pageToken=${page}` : ''}`);
        for (const d of j?.documents || []) out.push(docData(d));
        page = j?.nextPageToken || '';
      } while (page);
      return out;
    },
    async get(path) { return docData(await call(path)); },
    /** Grava só os campos informados (merge). */
    async patch(path, data) {
      const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
      return docData(await call(`${path}?${mask}`, { method: 'PATCH', body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toFs(v)])) }) }));
    },
  };
}

module.exports = { createFirestore, signJwt, toFs, fromFs };
