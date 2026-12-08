// O "cérebro" do player: pareamento por código, manifesto, pedidos e sinal de vida.
import {
  doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, getDoc, getDocFromServer, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { generatePairingCode, PAIRING_KIND, PAIRING_TTL_MS, HEARTBEAT_MS } from '@vertice/shared';
import { fb, ensureDeviceUser } from './firebase.js';
import { initPlatform, resolution, watchNetwork, local } from './platform.js';
import { MediaCache } from './cache.js';

const toMs = (v) => {
  if (v instanceof Timestamp) return v.toMillis();
  if (Array.isArray(v)) return v.map(toMs);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k in v) o[k] = toMs(v[k]);
    return o;
  }
  return v;
};

export function createDevice(onChange) {
  const cache = new MediaCache();
  let state = {
    phase: 'boot', // boot | pairing | paired | error
    uid: null,
    code: null,
    codeExpiresAt: null,
    companyId: null,
    screenId: null,
    manifest: local.get('manifest'),
    // Licença da empresa bloqueada (teste acabou, mensalidade em atraso, suspensa). Fica salvo para
    // a TV não voltar a tocar se reiniciar sem internet.
    licenseBlocked: local.get('licenseBlocked') === true,
    orders: [],
    sync: { status: 'synced', done: 0, total: 0 },
    network: { online: navigator.onLine, type: 'wifi' },
    error: null,
    cacheVersion: 0,
  };
  const set = (patch) => {
    state = { ...state, ...patch };
    onChange(state);
  };

  let info = {};
  let nowPlaying = null;
  let health = null; // { kind, since } (tela preta, imagem parada, outro app por cima)
  let pairingTimer = null;
  let offManifest = null;
  let offOrders = null;
  let ordersKey = null;
  let hbTimer = null;
  let lastSyncSent = null;
  let offCommand = null;
  const commandSubs = new Set();

  /** Chamada ao Firebase que não responde (rede da TV bloqueando, DNS, hotspot) não pode travar a tela. */
  const withTimeout = (promise, ms, what) => Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error(`${what}: sem resposta em ${Math.round(ms / 1000)}s`), { code: 'timeout' })), ms)),
  ]);

  async function start() {
    info = await initPlatform();
    watchNetwork((network) => set({ network }));
    const saved = local.get('pairing');
    if (saved) {
      // Abre tocando, mesmo offline: último manifesto salvo + mídias já baixadas.
      set({ phase: 'paired', ...saved });
      if (state.manifest) runSync(state.manifest);
    }
    let uid;
    for (let attempt = 0; ; attempt++) {
      try {
        uid = await withTimeout(ensureDeviceUser(), 15_000, 'Entrar no servidor');
        break;
      } catch (e) {
        // Primeiro boot sem internet (ou servidor inalcançável): espera e tenta de novo.
        console.warn('[vx] entrar', e.code || e.message || e);
        if (!saved) set({ phase: 'error', error: e.code === 'timeout' ? 'timeout' : 'offline', errorDetail: String(e.code || e.message || e).slice(0, 120) });
        await new Promise((r) => setTimeout(r, Math.min(30_000, 3000 * (attempt + 1))));
      }
    }
    set({ uid });
    subscribeDevice();
    // Sem resposta do servidor sobre este aparelho (rede lenta): não fica em "Preparando" para sempre.
    if (!saved) setTimeout(() => { if (state.phase === 'boot') startPairing(); }, 12_000);
  }

  /** Esquece tudo deste aparelho (pareamento, manifesto, mídias) e gera um código novo. */
  async function resetData() {
    try { local.set('pairing', null); local.set('manifest', null); } catch {}
    if (state.uid) await deleteDoc(doc(fb().db, 'devices', state.uid)).catch(() => {});
    onUnpaired();
  }

  /**
   * Ouve o registro deste aparelho (devices/{uid}). Só confia em respostas do servidor:
   * offline, quem mantém a TV tocando é o pareamento salvo localmente.
   * includeMetadataChanges: a confirmação do servidor às vezes chega só como metadado.
   */
  let offDevice = null;
  let deviceConfirmedAt = 0;
  function subscribeDevice() {
    offDevice?.();
    const { db } = fb();
    offDevice = onSnapshot(doc(db, 'devices', state.uid), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata.fromCache) return;
      if (snap.exists()) {
        deviceConfirmedAt = Date.now();
        const d = snap.data();
        if (d.kind === PAIRING_KIND.SCREEN) onPaired(d.companyId, d.targetId);
      } else if (!(state.phase === 'pairing' && !state.companyId)) {
        // Não existe no servidor: desconectada no painel (ou nunca pareou).
        onUnpaired();
      }
    }, (e) => {
      console.warn('[vx] devices', e.code || e);
      setTimeout(subscribeDevice, 10_000);
    });
  }

  /**
   * Leitura recusada (manifesto ou sinal de vida) costuma significar que a tela foi
   * desconectada. Recria o listener do aparelho do zero: um listener antigo pode ficar
   * com o dado velho e até contaminar leituras "do servidor" feitas por cima dele.
   */
  let lastVerify = 0;
  function verifyPairing() {
    if (!state.uid || Date.now() - lastVerify < 10_000) return;
    lastVerify = Date.now();
    subscribeDevice();
  }

  /* ---------- Pareamento ---------- */
  async function startPairing() {
    stopPairing();
    const { db } = fb();
    for (let i = 0; i < 6; i++) {
      const code = generatePairingCode();
      const expiresAt = Date.now() + PAIRING_TTL_MS;
      try {
        await withTimeout(setDoc(doc(db, 'pairings', code), {
          code,
          kind: PAIRING_KIND.SCREEN,
          uid: state.uid,
          platform: info.platform || 'web',
          model: info.model || null,
          appVersion: info.appVersion,
          claimed: false,
          createdAt: serverTimestamp(),
          expiresAt: Timestamp.fromMillis(expiresAt),
        }), 12_000, 'Gerar o código');
        set({ phase: 'pairing', code, codeExpiresAt: expiresAt, error: null });
        pairingTimer = setTimeout(async () => {
          await deleteDoc(doc(db, 'pairings', code)).catch(() => {});
          if (state.phase === 'pairing') startPairing();
        }, PAIRING_TTL_MS);
        return;
      } catch (e) {
        // Código já usado por outra TV (as regras recusam sobrescrever): tenta outro.
        if (e.code !== 'permission-denied') {
          console.warn('[vx] código', e.code || e.message || e);
          set({ phase: 'error', error: e.code === 'timeout' ? 'timeout' : 'offline', errorDetail: String(e.code || e.message || e).slice(0, 120) });
          setTimeout(startPairing, 10_000);
          return;
        }
      }
    }
  }
  function stopPairing() {
    clearTimeout(pairingTimer);
  }

  function onPaired(companyId, screenId) {
    stopPairing();
    local.set('pairing', { companyId, screenId });
    if (state.companyId === companyId && state.screenId === screenId && offManifest) {
      if (state.phase !== 'paired') set({ phase: 'paired' });
      return;
    }
    set({ phase: 'paired', companyId, screenId, code: null });
    watchManifest(companyId, screenId);
    // As regras só são conferidas ao abrir a escuta: renova a cada 15 min para a TV perceber
    // licença bloqueada (ou reativada) sem precisar reiniciar.
    clearInterval(manifestRenew);
    manifestRenew = setInterval(() => { if (state.screenId === screenId) watchManifest(companyId, screenId); }, 15 * 60_000);
    heartbeat();
    clearInterval(hbTimer);
    hbTimer = setInterval(heartbeat, HEARTBEAT_MS);
    watchCommands(companyId, screenId);
  }

  /* ---------- Manifesto (o que tocar) ---------- */
  let manifestRetry = null;
  let manifestRenew = null;
  let deniedAt = 0;
  function watchManifest(companyId, screenId) {
    const { db } = fb();
    offManifest?.();
    clearTimeout(manifestRetry);
    const retry = (ms) => { manifestRetry = setTimeout(() => state.screenId === screenId && watchManifest(companyId, screenId), ms); };
    offManifest = onSnapshot(doc(db, 'companies', companyId, 'manifests', screenId), (snap) => {
      const manifest = snap.exists() ? toMs(snap.data()) : null;
      // A primeira resposta pode vir do cache local, antes de o servidor recusar: só a resposta
      // do servidor prova que a licença está em dia.
      const fromServer = !snap.metadata.fromCache;
      if (fromServer) deniedAt = 0;
      local.set('manifest', manifest);
      if (fromServer && state.licenseBlocked) local.set('licenseBlocked', false);
      set(fromServer ? { manifest, licenseBlocked: false } : { manifest });
      if (manifest) runSync(manifest);
      watchOrders(manifest);
    }, (e) => {
      console.warn('[vx] manifest', e.code || e);
      offManifest = null;
      if (e.code !== 'permission-denied') return retry(15_000);
      // Recusado: ou a tela foi desconectada, ou a licença da empresa está bloqueada.
      // Recria o listener do aparelho (um listener antigo pode ter o dado velho): se o aparelho
      // sumiu, ele chama onUnpaired. Se o servidor confirmar que o aparelho existe e a leitura
      // for recusada de novo, é a licença.
      const prev = deniedAt;
      deniedAt = Date.now();
      if (prev && deviceConfirmedAt > prev) {
        local.set('licenseBlocked', true);
        set({ licenseBlocked: true });
        return retry(60_000);
      }
      lastVerify = 0;
      verifyPairing();
      retry(8_000);
    });
  }

  /* ---------- Comandos do painel (screens/{id}/live/command) ---------- */
  /**
   * O painel grava { id, type, at } em live/command. A TV executa cada id uma vez só e responde
   * em live/diagnostics.ack. Ao abrir, lê a última resposta para não repetir um comando antigo.
   */
  async function watchCommands(companyId, screenId) {
    offCommand?.();
    offCommand = null;
    const { db } = fb();
    const live = (name) => doc(db, 'companies', companyId, 'screens', screenId, 'live', name);
    let handled = local.get('lastCommand');
    try {
      const d = await getDoc(live('diagnostics'));
      handled = d.data()?.ack?.id || handled;
    } catch { /* sem internet: vale o que ficou salvo */ }
    if (state.screenId !== screenId) return;
    let first = true;
    offCommand = onSnapshot(live('command'), (snap) => {
      const c = snap.data();
      const novo = c?.id && c.id !== handled;
      // Na primeira leitura só executa se ninguém respondeu ainda e o comando é recente.
      const recente = !first || (c?.at && Math.abs(Date.now() - toMs(c.at)) < 5 * 60_000);
      first = false;
      if (!novo || !recente || snap.metadata.hasPendingWrites) return;
      handled = c.id;
      local.set('lastCommand', c.id);
      commandSubs.forEach((f) => f({ id: c.id, type: c.type, at: toMs(c.at) }));
    }, (e) => console.warn('[vx] comandos', e.code || e));
  }

  /** Foto da tela no histórico (Capturas): guarda as últimas 12. */
  async function addCapture(image) {
    if (!state.companyId || !state.screenId) throw new Error('Tela não pareada');
    const { db } = fb();
    const col = collection(db, 'companies', state.companyId, 'screens', state.screenId, 'captures');
    const id = String(Date.now());
    await setDoc(doc(col, id), { image, at: serverTimestamp() });
    const keep = (local.get('captures') || []).concat(id).slice(-12);
    const drop = (local.get('captures') || []).filter((x) => !keep.includes(x));
    local.set('captures', keep);
    await Promise.all(drop.map((x) => deleteDoc(doc(col, x)).catch(() => {})));
  }

  /** Exibições do dia (Relatórios) e minutos ligada (Energia): playStats/{tela}_{dia}, com os totais do dia. */
  async function writeStats(date, items, uptime) {
    if (!state.companyId || !state.screenId) return;
    const { db } = fb();
    await setDoc(doc(db, 'companies', state.companyId, 'playStats', `${state.screenId}_${date}`), {
      screenId: state.screenId, date, items, ...(uptime ? { uptime } : {}), updatedAt: serverTimestamp(),
    });
  }

  /** Grava um documento em screens/{id}/live (diagnóstico, foto da tela). */
  async function writeLive(name, data) {
    if (!state.companyId || !state.screenId) throw new Error('Tela não pareada');
    const { db } = fb();
    await setDoc(doc(db, 'companies', state.companyId, 'screens', state.screenId, 'live', name), { ...data, at: serverTimestamp() }, { merge: true });
  }

  /** Trajeto do dia (tela em veículo). */
  async function writeTrack(date, points) {
    if (!state.companyId || !state.screenId) return;
    const { db } = fb();
    await setDoc(doc(db, 'companies', state.companyId, 'tracks', `${state.screenId}_${date}`), {
      screenId: state.screenId, date, points, updatedAt: serverTimestamp(),
    });
  }

  function onUnpaired() {
    offManifest?.();
    offOrders?.();
    offCommand?.();
    offCommand = null;
    offManifest = offOrders = null;
    ordersKey = null;
    clearInterval(hbTimer);
    local.set('pairing', null);
    local.set('manifest', null);
    local.set('licenseBlocked', false);
    clearTimeout(manifestRetry);
    clearInterval(manifestRenew);
    cache.sync([], null); // apaga mídias da empresa anterior
    set({ companyId: null, screenId: null, manifest: null, orders: [], licenseBlocked: false });
    startPairing();
  }

  /* ---------- Mídias ---------- */
  function runSync(manifest) {
    const assets = manifest.assets || [];
    cache.sync(assets, (sync) => {
      set({ sync, cacheVersion: state.cacheVersion + 1 });
      noteFiles(assets, sync.status);
      // Avisa o painel na hora em que começa/termina de baixar (não espera o próximo minuto).
      if (sync.status !== lastSyncSent) {
        lastSyncSent = sync.status;
        heartbeat();
      }
    });
  }

  /* ---------- Pedidos (GerenciaAI) ---------- */
  function watchOrders(manifest) {
    const mode = manifest?.orderBoard?.mode || 'off';
    const key = mode === 'off' ? null : state.companyId;
    if (key === ordersKey) return;
    offOrders?.();
    offOrders = null;
    ordersKey = key;
    if (!key) return set({ orders: [] });
    const { db } = fb();
    const q = query(collection(db, 'companies', state.companyId, 'orders'), where('status', 'in', ['preparing', 'ready']));
    offOrders = onSnapshot(q, (s) => set({ orders: s.docs.map((d) => ({ id: d.id, ...toMs(d.data()) })) }), (e) => {
      console.warn('[vx] orders', e.code || e);
      // Ouvinte com erro para de vez: sem isto a TV deixava de receber as senhas até reiniciar.
      offOrders = null;
      ordersKey = null;
      if (e.code === 'permission-denied') verifyPairing();
      setTimeout(() => { if (!ordersKey) watchOrders(state.manifest); }, 10_000);
    });
  }

  /* ---------- Sinal de vida ---------- */
  // Diferença entre o relógio da TV e o do servidor (ms). O Video wall usa para as TVs trocarem juntas.
  const skews = [];
  async function measureClock(ref, t0) {
    try {
      const snap = await getDocFromServer(ref);
      const t1 = Date.now();
      const server = snap.get('lastSeen')?.toMillis?.();
      if (!server || t1 - t0 > 4000) return; // rede lenta demais: medida ruim
      skews.push(server - (t0 + t1) / 2);
      if (skews.length > 5) skews.shift();
      const sorted = [...skews].sort((a, b) => a - b);
      set({ clockOffset: Math.round(sorted[Math.floor(sorted.length / 2)]) });
    } catch { /* sem rede: fica a última medida */ }
  }

  let away = [];
  let apps = [];
  let appsKey = '';
  let appsPending = false;
  // Tela inicial do aparelho (o Vértice é o launcher padrão?) para o painel mostrar.
  let home = null;
  let homeKey = '';
  let homePending = false;
  let vitals = null;
  let vitalsKey = '';
  let vitalsPending = false;
  // Mídias já baixadas e as que faltam (Telas › Mídias desta tela): só quando a lista muda.
  let files = null;
  let filesKey = '';
  let filesPending = false;

  function noteFiles(assets, status) {
    if (filesKey === 'off') return;
    const ids = [...new Set(assets.map((a) => a.mediaId))];
    const ready = ids.filter((id) => cache.isReady(id)).slice(0, 300);
    const pending = ids.filter((id) => !cache.isReady(id)).slice(0, 300);
    const key = `${status}|${ready.join(',')}|${pending.join(',')}`;
    if (key === filesKey) return;
    filesKey = key;
    files = { ready, pending, status, at: Date.now() };
    filesPending = true;
  }

  async function heartbeat() {
    if (!state.companyId || !state.screenId) return;
    const { db } = fb();
    const ref = doc(db, 'companies', state.companyId, 'screens', state.screenId);
    const t0 = Date.now();
    try {
      await updateDoc(ref, {
        lastSeen: serverTimestamp(),
        appVersion: info.appVersion,
        platform: info.platform || 'web',
        model: info.model || null,
        resolution: resolution(),
        nowPlaying,
        syncState: state.sync,
        health: health ? { kind: health.kind, since: health.since, at: Date.now() } : null,
        // Períodos fora do player de propósito (tarefas agendadas): o serviço de alertas não avisa.
        away,
        // Apps do aparelho para escolher nas tarefas (só quando a lista muda).
        ...(appsPending ? { apps } : {}),
        ...(homePending ? { home } : {}),
        ...(vitalsPending ? { vitals } : {}),
        ...(filesPending ? { files } : {}),
      });
      appsPending = false;
      homePending = false;
      vitalsPending = false;
      filesPending = false;
      // A medida do relógio só faz falta no Video wall; nas outras telas economiza uma leitura.
      if (state.manifest?.wall) measureClock(ref, t0);
    } catch (e) {
      console.warn('[vx] heartbeat', e.code || e);
      // Regras ainda sem o campo novo "home": deixa de mandar e segue com o sinal de vida normal.
      if (e.code === 'permission-denied' && vitalsPending) { vitalsPending = false; vitals = null; vitalsKey = 'off'; return heartbeat(); }
      if (e.code === 'permission-denied' && homePending) { homePending = false; home = null; homeKey = 'off'; return heartbeat(); }
      if (e.code === 'permission-denied' && filesPending) { filesPending = false; files = null; filesKey = 'off'; return heartbeat(); }
      if (e.code === 'permission-denied' || e.code === 'not-found') verifyPairing();
    }
  }

  return {
    start,
    resetData,
    retry: () => { set({ error: null, errorDetail: null }); if (state.uid) startPairing(); else start(); },
    cache,
    getState: () => state,
    /** O player avisa o que está no ar (vai no próximo sinal de vida). */
    setNowPlaying(item) {
      nowPlaying = item ? { mediaId: item.mediaId, name: item.name } : null;
    },
    /**
     * Diagnóstico da tela (services/health.js). Mudou o problema: manda na hora, sem esperar o
     * próximo minuto (com outro app por cima o Android pode pausar o player logo depois).
     */
    setHealth(h) {
      const changed = (h?.kind || null) !== (health?.kind || null);
      health = h ? { kind: h.kind, since: h.since } : null;
      if (changed) heartbeat();
    },
    setAway(list) {
      away = Array.isArray(list) ? list.slice(0, 8) : [];
    },
    setHome(h) {
      if (homeKey === 'off') return;
      const v = h ? { isDefault: !!h.isDefault, kind: h.kind || null, name: h.currentName ? String(h.currentName).slice(0, 60) : null, overlay: h.canOverlay ?? null, owner: h.deviceOwner ?? null, at: Date.now() } : null;
      const key = JSON.stringify(v && { ...v, at: 0 });
      if (key === homeKey) return;
      home = v;
      homeKey = key;
      homePending = true;
      heartbeat();
    },
    /** Saúde do aparelho (a cada 15 min): o painel calcula o risco de falha com ela. */
    setVitals(v) {
      if (vitalsKey === 'off' || !v) return;
      const key = JSON.stringify({ ...v, at: 0, memAvailMB: Math.round((v.memAvailMB || 0) / 50) });
      if (key === vitalsKey) return;
      vitals = v;
      vitalsKey = key;
      vitalsPending = true;
    },
    setApps(list) {
      const key = JSON.stringify(list || []);
      if (key === appsKey) return;
      apps = (list || []).slice(0, 150);
      appsKey = key;
      appsPending = true;
      heartbeat();
    },
    /** Comandos vindos do painel. Devolve a função que para de ouvir. */
    onCommand(fn) {
      commandSubs.add(fn);
      return () => commandSubs.delete(fn);
    },
    writeLive,
    writeTrack,
    addCapture,
    writeStats,
  };
}
