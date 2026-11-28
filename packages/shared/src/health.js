/**
 * SAÚDE DA TELA (alerta de tela parada).
 *
 * A TV confere sozinha, a cada minuto, se está mostrando o que devia:
 *  - Tela preta: a foto da tela está quase toda preta enquanto passa imagem ou aplicativo.
 *  - Imagem parada: a programação trocou de mídia, mas a foto da tela não mudou; ou o vídeo
 *    não anda; ou a mesma mídia ficou na tela muito além do tempo dela.
 *  - Outro aplicativo por cima: o player saiu da frente (alguém abriu outro app ou o canal da TV).
 *
 * A TV manda só o diagnóstico ({ kind, since }) no sinal de vida. Quem decide se avisa é o serviço
 * de alertas (tempo mínimo de cada problema, só no horário de funcionamento, sem repetir).
 */

export const HEALTH_KINDS = {
  black: { label: 'Tela preta', minutes: 5, text: 'a tela está preta' },
  frozen: { label: 'Imagem parada', minutes: 5, text: 'a imagem não muda, embora a programação devesse trocar' },
  covered: { label: 'Outro aplicativo por cima', minutes: 10, text: 'outro aplicativo está na frente do player' },
};

export const HEALTH_DEFAULTS = {
  enabled: true,
  black: 5,
  frozen: 5,
  covered: 10,
  repeatHours: 6,
};

export function normalizeHealthSettings(h) {
  const x = { ...HEALTH_DEFAULTS, ...(h || {}) };
  const min = (v, d) => Math.min(120, Math.max(2, Math.round(Number(v)) || d));
  return {
    enabled: x.enabled !== false,
    black: min(x.black, 5),
    frozen: min(x.frozen, 5),
    covered: min(x.covered, 10),
    repeatHours: Math.min(48, Math.max(1, Math.round(Number(x.repeatHours)) || 6)),
  };
}

/* ---------------- Análise da foto da tela ---------------- */

/** Brilho médio e variação de uma imagem em tons de cinza (0–255). */
export function frameStats(gray) {
  const n = gray?.length || 0;
  if (!n) return { mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += gray[i];
  const mean = sum / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (gray[i] - mean) ** 2;
  return { mean: Math.round(mean * 10) / 10, std: Math.round(Math.sqrt(v / n) * 10) / 10 };
}

/** Quase tudo preto e sem desenho: tela preta. */
export const isBlackFrame = ({ mean, std }) => mean < 14 && std < 8;

/**
 * "Impressão digital" da imagem (hash por média): cada ponto vira 1 bit (acima ou abaixo da média).
 * Imagens iguais dão o mesmo hash; mudanças pequenas (relógio, compressão) mudam poucos bits.
 */
export function frameHash(gray) {
  const n = gray?.length || 0;
  if (!n) return '';
  let sum = 0;
  for (let i = 0; i < n; i++) sum += gray[i];
  const mean = sum / n;
  let bits = '';
  for (let i = 0; i < n; i++) bits += gray[i] > mean ? '1' : '0';
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4).padEnd(4, '0'), 2).toString(16);
  return hex;
}

/** Quantos bits diferem entre dois hashes (Infinity se não dá para comparar). */
export function hashDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** Mesma imagem (tolera relógio andando, legenda correndo pequena e compressão). */
export const sameFrame = (a, b, bits = a ? Math.max(4, Math.round(a.length * 4 * 0.03)) : 4) => hashDistance(a, b) <= bits;

/* ---------------- Vigia (roda na TV) ---------------- */

/**
 * Acompanha as amostras e diz qual problema está acontecendo (e desde quando).
 * Cada amostra: {
 *   at, active (deve estar tocando: aberto, pareado, sem alerta), visible (player na frente),
 *   item: { key, type, since, durationSec } | null, multi (a sequência tem mais de 1 item),
 *   frame: { mean, std, hash } | null, video: { time, paused, ready } | null
 * }
 */
export function createHealthTracker() {
  let issue = null; // { kind, since }
  // null = sem o problema; número = desde quando (ms).
  let coveredSince = null;
  let blackSince = null;
  let frozenSince = null;
  let lastHash = '';
  let hashSince = null;
  let keysSinceHash = new Set();
  let lastVideo = null;

  const pickIssue = (at) => {
    // Ordem de gravidade: por cima > preta > parada.
    const cand = coveredSince != null ? { kind: 'covered', since: coveredSince }
      : blackSince != null ? { kind: 'black', since: blackSince }
        : frozenSince != null ? { kind: 'frozen', since: frozenSince } : null;
    if (!cand) issue = null;
    else if (!issue || issue.kind !== cand.kind) issue = { ...cand };
    else issue = { kind: issue.kind, since: Math.min(issue.since, cand.since) };
    return issue ? { ...issue, checkedAt: at } : null;
  };

  function reset() {
    issue = null;
    coveredSince = blackSince = frozenSince = null;
    lastHash = '';
    hashSince = null;
    keysSinceHash = new Set();
    lastVideo = null;
  }

  function observe(s) {
    const at = Number.isFinite(s.at) ? s.at : Date.now();
    if (!s.active) { reset(); return null; }

    // Outro aplicativo por cima (ou TV em outro canal com o player em segundo plano).
    coveredSince = s.visible === false ? coveredSince ?? at : null;

    const it = s.item;
    const isVideo = it?.type === 'video';
    // Tela preta: só vale para imagem e aplicativo (no Android o vídeo sai preto na foto).
    if (s.frame && it && !isVideo && isBlackFrame(s.frame)) blackSince = blackSince ?? at;
    else if (s.frame || !it) blackSince = null;

    // Imagem parada.
    let frozen = false;
    if (s.frame?.hash && !isVideo) {
      if (lastHash && sameFrame(lastHash, s.frame.hash)) {
        if (it?.key) keysSinceHash.add(it.key);
      } else {
        lastHash = s.frame.hash;
        hashSince = at;
        keysSinceHash = new Set(it?.key ? [it.key] : []);
      }
      // A programação passou por outra mídia e a imagem continuou igual.
      if (keysSinceHash.size >= 2) frozen = true;
    } else if (isVideo) {
      lastHash = '';
      keysSinceHash = new Set();
    }
    // Vídeo que não anda (sem estar pausado).
    if (isVideo && s.video) {
      if (lastVideo && lastVideo.key === it.key && !s.video.paused && Math.abs(s.video.time - lastVideo.time) < 0.5) frozen = true;
      lastVideo = { key: it.key, time: s.video.time };
    } else lastVideo = null;
    // Mesma mídia muito além do tempo dela (o player não trocou), numa sequência com mais de um item.
    if (it && s.multi && Number.isFinite(it.since)) {
      const limit = Math.max(60, (Number(it.durationSec) || 30) * 2 + 60) * 1000;
      if (at - it.since > limit) frozen = true;
    }
    if (frozen) frozenSince = frozenSince ?? (hashSince != null && keysSinceHash.size >= 2 ? hashSince : at);
    else frozenSince = null;

    return pickIssue(at);
  }

  return { observe, reset, current: () => issue };
}

/* ---------------- Painel e serviço de alertas ---------------- */

/**
 * Problema da tela que já passou do tempo mínimo (null se está tudo bem).
 * Só vale com sinal de vida recente (tela sem contato é outro alerta: "parou de responder").
 */
export function healthIssue(screen, settings, now = Date.now()) {
  const h = screen?.health;
  if (!h?.kind || !HEALTH_KINDS[h.kind]) return null;
  const last = typeof screen.lastSeen === 'number' ? screen.lastSeen : screen.lastSeen?.toMillis?.() || 0;
  // Com outro aplicativo na frente o Android pode pausar o player (e o sinal de vida para): o último
  // diagnóstico continua valendo até a tela contar como offline (60 min).
  const maxAge = h.kind === 'covered' ? 60 * 60_000 : 5 * 60_000;
  if (!last || now - last > maxAge) return null;
  const cfg = normalizeHealthSettings(settings);
  const since = Number(h.since) || last;
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < cfg[h.kind]) return null;
  return { kind: h.kind, label: HEALTH_KINDS[h.kind].label, since, minutes };
}

/** Frase para o aviso (painel, e-mail, WhatsApp). */
export function healthText(screen, issue, unitName = '') {
  const where = unitName ? ` (${unitName})` : '';
  const t = { black: 'a tela está preta', frozen: 'a imagem não muda, embora a programação devesse trocar', covered: 'outro aplicativo está na frente do player' }[issue.kind];
  const fix = issue.kind === 'covered'
    ? 'Abra o Vértice Player na TV ou reinicie pelo painel (Telas › Reiniciar).'
    : 'Reinicie o aplicativo pelo painel (Telas › Reiniciar) ou confira a TV no local.';
  return `${screen.name || screen.code || 'Tela'}${where}: ${t} há ${issue.minutes} min. ${fix}`;
}
