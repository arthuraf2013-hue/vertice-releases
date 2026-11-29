// Vértice: envio e recebimento de WhatsApp pelos provedores (Z-API, Evolution API, uazapi ou um
// webhook próprio). Usado pelos alertas (worker.js) e pela Vera no WhatsApp (vera-whatsapp.js).
//
// Variáveis: WHATSAPP_PROVIDER = zapi | evolution | uazapi | webhook
//   zapi: ZAPI_INSTANCE, ZAPI_TOKEN, ZAPI_CLIENT_TOKEN
//   evolution: EVOLUTION_URL, EVOLUTION_INSTANCE, EVOLUTION_APIKEY
//   uazapi: UAZAPI_URL, UAZAPI_TOKEN
//   webhook: WHATSAPP_WEBHOOK_URL, WHATSAPP_WEBHOOK_TOKEN

/** Manda um texto para cada número. Devolve 'enviado' ou o motivo de não ter mandado. */
export async function sendWhatsApp(numbers, text, env = process.env, doFetch = fetch) {
  const provider = env.WHATSAPP_PROVIDER;
  const list = (Array.isArray(numbers) ? numbers : [numbers]).filter(Boolean);
  if (!list.length) return 'sem destinatário';
  if (!provider) return 'WhatsApp não configurado no servidor';
  for (const phone of list) {
    let url; const headers = { 'Content-Type': 'application/json' }; let body;
    if (provider === 'zapi') {
      url = `https://api.z-api.io/instances/${env.ZAPI_INSTANCE}/token/${env.ZAPI_TOKEN}/send-text`;
      if (env.ZAPI_CLIENT_TOKEN) headers['Client-Token'] = env.ZAPI_CLIENT_TOKEN;
      body = { phone, message: text };
    } else if (provider === 'evolution') {
      url = `${String(env.EVOLUTION_URL || '').replace(/\/$/, '')}/message/sendText/${env.EVOLUTION_INSTANCE}`;
      headers.apikey = env.EVOLUTION_APIKEY;
      body = { number: phone, text };
    } else if (provider === 'uazapi') {
      url = `${String(env.UAZAPI_URL || '').replace(/\/$/, '')}/send/text`;
      headers.token = env.UAZAPI_TOKEN;
      body = { number: phone, text };
    } else {
      url = env.WHATSAPP_WEBHOOK_URL;
      if (env.WHATSAPP_WEBHOOK_TOKEN) headers.Authorization = `Bearer ${env.WHATSAPP_WEBHOOK_TOKEN}`;
      body = { to: phone, text };
    }
    const res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`WhatsApp (${provider}) respondeu ${res.status}`);
  }
  return 'enviado';
}

const MAX_DOWNLOAD = 64 * 1024 * 1024;

async function readLimited(res) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_DOWNLOAD) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_DOWNLOAD) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
  return buf;
}
const fromB64 = (s) => Buffer.from(String(s).replace(/^data:[^;]+;base64,/, ''), 'base64');

/**
 * Baixa a mídia de uma mensagem recebida (veja parseInbound em @vertice/shared). → { buf, mime }
 * Erro com code 'TOO_BIG' acima de 64 MB.
 */
export async function downloadMedia(media, env = process.env, doFetch = fetch) {
  let mime = media.mime || '';
  if (media.base64) {
    const buf = fromB64(media.base64);
    if (buf.length > MAX_DOWNLOAD) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
    return { buf, mime };
  }
  const provider = env.WHATSAPP_PROVIDER;
  if (provider === 'evolution' && media.ref?.key) {
    const url = `${String(env.EVOLUTION_URL || '').replace(/\/$/, '')}/chat/getBase64FromMediaMessage/${env.EVOLUTION_INSTANCE}`;
    const res = await doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.EVOLUTION_APIKEY }, body: JSON.stringify({ message: { key: media.ref.key }, convertToMp4: false }) });
    if (!res.ok) throw new Error(`Evolution não entregou a mídia (${res.status})`);
    const j = await res.json();
    const buf = fromB64(j.base64 || '');
    if (buf.length > MAX_DOWNLOAD) throw Object.assign(new Error('grande demais'), { code: 'TOO_BIG' });
    return { buf, mime: j.mimetype || mime };
  }
  if (provider === 'uazapi' && media.ref?.id) {
    const url = `${String(env.UAZAPI_URL || '').replace(/\/$/, '')}/message/download`;
    const res = await doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', token: env.UAZAPI_TOKEN }, body: JSON.stringify({ id: media.ref.id, return_base64: false, return_link: true }) });
    if (res.ok) {
      const j = await res.json();
      if (j.base64Data) return { buf: fromB64(j.base64Data), mime: j.mimetype || mime };
      if (j.fileURL) media = { ...media, url: j.fileURL };
      if (j.mimetype) mime = j.mimetype;
    }
  }
  if (!media.url) throw new Error('A mensagem não trouxe o arquivo.');
  const res = await doFetch(media.url);
  if (!res.ok) throw new Error(`Não consegui baixar a mídia (${res.status})`);
  const buf = await readLimited(res);
  return { buf, mime: mime || (res.headers.get('content-type') || '').split(';')[0] };
}

/** Largura e altura de JPG, PNG, GIF e WEBP pelo cabeçalho (sem bibliotecas). */
export function imageSize(buf) {
  try {
    if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf.toString('ascii', 0, 3) === 'GIF') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const kind = buf.toString('ascii', 12, 16);
      if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch { /* cabeçalho estranho */ }
  return { width: null, height: null };
}

/** Tipo pelo conteúdo (o provedor às vezes manda o mime errado). */
export function sniffMime(buf, fallback = '') {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  return fallback;
}
export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm' };
