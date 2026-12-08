// Backend de demonstração: tudo em memória, com dados de exemplo e telas "vivas".
// Usado quando não há configuração do Firebase (ou com `vite --mode demo`).
// Serve para prévias, apresentações comerciais e para desenvolver sem internet.
import {
  PAIRING_KIND, ORDER_BOARD_DEFAULTS, screenCode, normalizePairingCode, isValidPairingCode, buildManifest, nextPaidUntil,
} from '@vertice/shared';
import { seedDemo } from './seed.js';
import { demoAudience, demoAgent, demoQrStats } from './demoAgent.js';

const NOW = Symbol('now');
const DELETE = Symbol('delete');
const INC = (n) => ({ __inc: n });

/** Campanha de exemplo montada com o que foi digitado (a IA de verdade fica no servidor). */
function demoCampaign(input) {
  const lines = String(input.products || 'Pão francês | 0,90\nBolo de rolo | 38,00\nCafé coado | 5,00').split(/\n/).map((l) => l.split('|').map((x) => x.trim())).filter((x) => x[0]).slice(0, 3);
  const goal = String(input.goal || 'Vender mais no café da manhã').trim();
  return {
    left: 57,
    name: `Campanha: ${goal}`.slice(0, 60),
    ticker: `${goal} · Peça no balcão · Aceitamos Pix`.slice(0, 90),
    slots: [{ days: [1, 2, 3, 4, 5, 6], start: '06:00', end: '10:00' }, { days: [0], start: '07:00', end: '11:00' }],
    pieces: [
      { template: 'welcome', seconds: 10, fields: { overline: 'BOM DIA', title: input.store || 'Padaria Boa Massa', text: goal } },
      ...lines.map(([name, price], i) => ({ template: 'offer', seconds: 12, fields: { badge: i ? 'APROVEITE' : 'SÓ HOJE', product: name, detail: 'Fresquinho, feito aqui', price: price || '', unit: '', footnote: 'Enquanto durar o estoque' } })),
      { template: 'notice', seconds: 10, fields: { icon: 'clock', overline: 'HORÁRIO', title: input.hours || 'Todo dia das 6h às 20h', text: 'Peça pelo WhatsApp e retire sem fila.' } },
    ],
  };
}
function demoTranslate(input) {
  const dict = { en: { 'SÓ HOJE': 'TODAY ONLY', OFERTA: 'DEAL', 'BOM DIA': 'GOOD MORNING', 'SEJA BEM-VINDO': 'WELCOME' }, es: { 'SÓ HOJE': 'SOLO HOY', OFERTA: 'OFERTA', 'BOM DIA': 'BUENOS DÍAS', 'SEJA BEM-VINDO': 'BIENVENIDO' } };
  const out = {};
  for (const l of input.langs || []) out[l] = Object.fromEntries(Object.entries(input.texts || {}).map(([k, v]) => [k, dict[l]?.[v] || `${v} (${l.toUpperCase()})`]));
  return { left: 56, translations: out };
}
export function createDemoBackend() {
  /** path → objeto */
  const store = new Map();
  const listeners = new Set(); // { path, isCol, q, cb }
  let user = null;
  const authCbs = new Set();
  let idn = 0;

  const newId = () => `d${Date.now().toString(36)}${(idn++).toString(36)}`;
  const parent = (path) => path.split('/').slice(0, -1).join('/');
  const clone = (v) => (v === undefined ? v : structuredClone(v));

  const apply = (prev, data) => {
    const next = { ...(prev || {}) };
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      // Suporte a "a.b" como no Firestore.
      const keys = k.split('.');
      let o = next;
      for (const kk of keys.slice(0, -1)) o = o[kk] = { ...(o[kk] || {}) };
      const last = keys[keys.length - 1];
      if (v === DELETE) delete o[last];
      else if (v === NOW) o[last] = Date.now();
      else if (v instanceof Date) o[last] = v.getTime();
      else if (v && typeof v === 'object' && '__inc' in v) o[last] = (o[last] || 0) + v.__inc;
      else o[last] = clone(v);
    }
    return next;
  };

  const matchQ = (d, q = {}) =>
    (q.where || []).every(([f, op, val]) => {
      const v = f.split('.').reduce((o, k) => o?.[k], d);
      if (op === '==') return v === val;
      if (op === '!=') return v !== val;
      if (op === 'in') return val.includes(v);
      if (op === 'array-contains') return Array.isArray(v) && v.includes(val);
      if (op === 'array-contains-any') return Array.isArray(v) && v.some((x) => val.includes(x));
      if (op === '>=') return v >= val;
      if (op === '<=') return v <= val;
      if (op === '>') return v > val;
      if (op === '<') return v < val;
      return true;
    });

  const readCol = (path, q = {}) => {
    let docs = [];
    for (const [p, d] of store) if (parent(p) === path && matchQ(d, q)) docs.push({ id: p.split('/').pop(), ...clone(d) });
    if (q.orderBy) {
      const [f, dir] = q.orderBy;
      docs.sort((a, b) => ((a[f] ?? 0) > (b[f] ?? 0) ? 1 : -1) * (dir === 'desc' ? -1 : 1));
    }
    if (q.limit) docs = docs.slice(0, q.limit);
    return docs;
  };
  const readDoc = (path) => (store.has(path) ? { id: path.split('/').pop(), ...clone(store.get(path)) } : null);

  let pending = false;
  const notify = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      for (const l of listeners) l.group ? l.cb() : l.cb(l.isCol ? readCol(l.path, l.q) : readDoc(l.path));
    });
  };

  const write = (path, data, { merge = false, update = false } = {}) => {
    if (update && !store.has(path)) throw new Error(`Documento não existe: ${path}`);
    store.set(path, apply(merge || update ? store.get(path) : {}, data));
    notify();
    if (/\/screens\/[^/]+\/live\/command$/.test(path)) setTimeout(() => simulateTv(path, store.get(path)), 900);
  };

  /** Simula a TV respondendo ao controle remoto (só no modo demonstração). */
  function simulateTv(cmdPath, cmd) {
    const live = cmdPath.replace(/\/command$/, '');
    const msg = {
      identify: 'Código mostrado na TV por 15 segundos.', menu: 'Menu aberto na TV.', reload: 'Recarregando.',
      restart: 'Reiniciando o player.', update: 'Versão mais recente', screenshot: 'Foto da tela enviada.', diagnostics: 'Diagnóstico atualizado.',
    }[cmd.type];
    if (cmd.type === 'screenshot' && typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 960;
      cv.height = 540;
      const g = cv.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 960, 540);
      grad.addColorStop(0, '#0f1f4d');
      grad.addColorStop(1, '#060b1c');
      g.fillStyle = grad;
      g.fillRect(0, 0, 960, 540);
      g.fillStyle = '#050a1a';
      g.fillRect(700, 0, 260, 540);
      g.fillStyle = '#e8a93a';
      g.font = '700 22px sans-serif';
      g.fillText('OFERTA DA SEMANA', 48, 120);
      g.fillStyle = '#eef2f7';
      g.font = '700 64px sans-serif';
      g.fillText('Pão francês', 48, 200);
      g.fillText('R$ 12,90 /kg', 48, 280);
      g.fillStyle = '#e8a93a';
      g.font = '700 18px sans-serif';
      g.fillText('PRONTOS', 724, 48);
      g.fillStyle = '#eef2f7';
      g.font = '700 44px sans-serif';
      ['139', '137', '138'].forEach((n, i) => g.fillText(n, 724, 120 + i * 80));
      const image = cv.toDataURL('image/jpeg', 0.7);
      store.set(`${live}/screenshot`, { image, at: Date.now() });
      store.set(`${live.replace(/\/live$/, '')}/captures/${Date.now()}`, { image, at: Date.now() });
    }
    store.set(`${live}/diagnostics`, {
      ...(store.get(`${live}/diagnostics`) || {}),
      at: Date.now(), appVersion: '0.3.0', nativeVersion: '0.3.0', shell: 'android', platform: 'Android 11', model: 'Amlogic X96 Max',
      resolution: '1920×1080', uptimeMin: 1324, online: true, networkType: 'wifi',
      latency: { internet: 48, firebase: 61, mediaServer: 22 },
      storage: { freeBytes: 9.2e9, totalBytes: 27.5e9, mediaBytes: 734e6, mediaFiles: 12 },
      sync: { status: 'synced', done: 12, total: 12 }, phase: 'paired',
      update: { status: 'uptodate', label: 'Versão mais recente', lastCheck: Date.now() - 20 * 60_000 },
      errors: [{ at: Date.now() - 42 * 60_000, level: 'warn', msg: '[vx] falha ao baixar m9 (internet caiu por 2 min)' }],
      ack: { id: cmd.id, type: cmd.type, ok: true, message: msg, doneAt: Date.now() },
    });
    notify();
  }

  // Dados de exemplo.
  seedDemo({ set: (p, d) => store.set(p, apply({}, d)), NOW });
  // Manifestos de exemplo (no Firebase eles são compilados pelo painel ao publicar).
  for (const [path, company] of [...store.entries()].filter(([p]) => /^companies\/[^/]+$/.test(p))) {
    const col = (name) => [...store.entries()].filter(([p]) => p.startsWith(`${path}/${name}/`) && p.split('/').length === 4).map(([p, d]) => ({ id: p.split('/').pop(), ...d }));
    const schedules = col('schedules').filter((x) => x.status === 'published');
    for (const screen of col('screens')) {
      store.set(`${path}/manifests/${screen.id}`, buildManifest({ screen, schedules, playlists: col('playlists'), media: col('media'), company, priceLists: col('priceLists'), walls: col('videowalls'), layouts: col('layouts'), units: col('units') }));
    }
  }
  const companyId = 'demo';

  // Simula as TVs: as online renovam o sinal de vida e "trocam de mídia".
  setInterval(() => {
    for (const [p, d] of store) {
      if (/^companies\/demo\/screens\/[^/]+$/.test(p) && d.simulate === 'live') {
        store.set(p, { ...d, lastSeen: Date.now() });
      }
    }
    notify();
  }, 20_000);

  // Simula o GerenciaAI: de tempos em tempos um pedido fica pronto.
  const names = ['Maria Silva', 'João Pedro Lima', 'Ana Beatriz', 'Carlos Souza', 'Fernanda Rocha', 'Rafael Melo'];
  let orderSeq = 140;
  setInterval(() => {
    const prep = readCol(`companies/${companyId}/orders`, { where: [['status', '==', 'preparing']] });
    if (prep.length) {
      const o = prep.sort((a, b) => a.createdAt - b.createdAt)[0];
      write(`companies/${companyId}/orders/${o.id}`, { status: 'ready', readyAt: NOW }, { update: true });
    }
    const id = newId();
    write(`companies/${companyId}/orders/${id}`, {
      number: String(++orderSeq), customerName: names[orderSeq % names.length], status: 'preparing',
      unitId: 'u1', source: 'gerenciaai', terminal: 'Caixa 1', createdAt: NOW,
    });
  }, 25_000);

  return {
    kind: 'demo',
    NOW,
    DELETE,
    inc: INC,

    auth: {
      onChange(cb) {
        authCbs.add(cb);
        // Entra direto com a usuária de demonstração.
        queueMicrotask(() => cb(user));
        return () => authCbs.delete(cb);
      },
      async signIn(email) {
        user = { uid: 'demo-owner', email: email || 'cristina@boamassa.com.br', name: 'Cristina Albuquerque' };
        authCbs.forEach((cb) => cb(user));
      },
      async signUp({ name, email }) {
        user = { uid: 'demo-owner', email, name };
        authCbs.forEach((cb) => cb(user));
      },
      async signOut() {
        user = null;
        authCbs.forEach((cb) => cb(user));
      },
      async resetPassword() {},
      async platformSettings() { return readDoc('platform/settings') || {}; },
      async acceptInvite() { return false; },
    },

    watchDoc(path, cb) {
      const l = { path, isCol: false, cb };
      listeners.add(l);
      queueMicrotask(() => cb(readDoc(path)));
      return () => listeners.delete(l);
    },
    watchCol(path, q, cb) {
      const l = { path, isCol: true, q, cb };
      listeners.add(l);
      queueMicrotask(() => cb(readCol(path, q)));
      return () => listeners.delete(l);
    },
    getDoc: async (path) => readDoc(path),
    watchGroup(name, cb) {
      const re = new RegExp(`^(.+/)?${name}/[^/]+$`);
      const read = () => [...store.keys()].filter((k) => re.test(k)).map((k) => ({ id: k.split('/').pop(), path: k, ...clone(store.get(k)) }));
      const l = { path: '__group__', isCol: true, q: null, cb: () => cb(read()), group: true };
      listeners.add(l);
      queueMicrotask(() => cb(read()));
      return () => listeners.delete(l);
    },
    getCol: async (path, q) => readCol(path, q),
    newId: () => newId(),
    set: async (path, data, merge = false) => write(path, data, { merge }),
    update: async (path, data) => write(path, data, { update: true }),
    async add(colPath, data) {
      const id = newId();
      write(`${colPath}/${id}`, data);
      return id;
    },
    async remove(path) {
      store.delete(path);
      notify();
    },
    mediaServerUrl: 'https://midias.vettasistemas.com.br',
    /** Assistente na demonstração: entende alguns pedidos por palavras-chave (sem chave de IA). */
    aiAgent: (cid, payload) => demoAgent(payload),
    /** Chave da IA na demonstração: guarda só o final, sem testar de verdade. */
    async aiKey(cid, method = 'GET', body = null) {
      await new Promise((r) => setTimeout(r, 700));
      const k = `demo-ia-${cid}`;
      if (method === 'PUT') {
        if (!/^[A-Za-z0-9_-]{30,80}$/.test(body?.key || '')) throw new Error('Essa não parece uma chave do Gemini. Copie a chave inteira (começa com AIza).');
        sessionStorage.setItem(k, body.key.slice(-4));
        return { ok: true, source: cid === '_vetta' ? 'vetta' : 'empresa', last4: body.key.slice(-4) };
      }
      if (method === 'DELETE') { sessionStorage.removeItem(k); return { ok: true, source: 'vetta' }; }
      const own = sessionStorage.getItem(k);
      return own ? { source: cid === '_vetta' ? 'vetta' : 'empresa', last4: own, provider: 'gemini' } : { source: cid === '_vetta' ? null : 'vetta', last4: '', provider: 'gemini' };
    },
    async qrStats() { await new Promise((r) => setTimeout(r, 300)); return demoQrStats(); },
    /** Soundtrack na demonstração: zonas e faixas de exemplo, nada sai do navegador. */
    async soundtrack(cid, method = 'GET', body = null) {
      await new Promise((r) => setTimeout(r, 500));
      const k = `demo-st-${cid}`;
      const zones = [{ id: 'zona-salao', name: 'Salão', location: 'Boa Viagem', paired: true }, { id: 'zona-varanda', name: 'Varanda', location: 'Boa Viagem', paired: true }, { id: 'zona-cf', name: 'Loja', location: 'Casa Forte', paired: false }];
      if (method === 'PUT') {
        if (String(body?.token || '').trim().length < 20) throw new Error('Não reconheci esse token. Copie o token de API inteiro da Soundtrack.');
        sessionStorage.setItem(k, body.token.trim().slice(-4));
        return { ok: true, connected: true, last4: body.token.trim().slice(-4), zones };
      }
      if (method === 'DELETE') { sessionStorage.removeItem(k); return { ok: true }; }
      if (method === 'POST') return { ok: true, ...(body?.action === 'volume' ? { volume: body.volume } : {}) };
      const last4 = sessionStorage.getItem(k);
      return last4 ? { connected: true, last4, zones } : { connected: false, zones: [] };
    },
    async soundtrackNow(cid, zone) {
      await new Promise((r) => setTimeout(r, 300));
      const list = [['Águas de Março', 'Elis Regina & Tom Jobim'], ['Mas Que Nada', 'Jorge Ben Jor'], ['O Barquinho', 'Nara Leão']];
      const [title, artist] = list[Math.floor(Date.now() / 180_000) % list.length];
      return sessionStorage.getItem(`demo-st-${cid}`) ? { connected: true, now: { title, artist, image: null, zone } } : { connected: false, now: null };
    },
    async densityMeasure() { throw new Error('Sem servidor de mídias na demonstração.'); },
    async audienceEstimate(cid, input) { await new Promise((r) => setTimeout(r, 900)); return demoAudience(input); },
    /** IA na demonstração: três sugestões fixas, montadas com o que foi digitado. */
    async aiText(cid, input) {
      await new Promise((r) => setTimeout(r, 900));
      if (input.mode === 'quiz') {
        const t = input.topic || 'conhecimentos gerais';
        return { left: 58, questions: [
          [`(Exemplo sobre ${t}) Quantos dias tem uma semana?`, '7', '5', '6', '8'],
          [`(Exemplo sobre ${t}) Qual cor resulta de azul com amarelo?`, 'Verde', 'Roxo', 'Laranja', 'Marrom'],
        ] };
      }
      if (input.mode === 'campaign') return demoCampaign(input);
      if (input.mode === 'translate') return demoTranslate(input);
      if (input.mode === 'help') {
        return { left: 58, answer: 'Na demonstração o assistente responde com um exemplo.\nPara a TV desligar às 22h, vá em Empresa › Horário, ligue o horário de funcionamento e coloque o fechamento às 22:00. Fora do horário a tela fica preta e nada toca.' };
      }
      const p = input.product || 'Pão de queijo';
      const price = input.price ? ` por R$ ${input.price}` : '';
      return {
        left: 59,
        options: [
          { badge: 'SÓ HOJE', title: `${p} quentinho`.slice(0, 32), detail: `Saindo do forno agora${price}. Peça no balcão.`.slice(0, 70), footnote: 'Enquanto durar o estoque' },
          { badge: 'NOVIDADE', title: `Prove o ${p.toLowerCase()}`.slice(0, 32), detail: 'Receita da casa, feita aqui todos os dias.', footnote: '' },
          { badge: 'OFERTA', title: p.slice(0, 32), detail: `O preferido da clientela${price}.`.slice(0, 70), footnote: 'Válido nesta loja' },
        ],
      };
    },
    /** Loja na demonstração: cria o pedido como pago na hora (não há cobrança de verdade). */
    async storeCheckout(cid, input) {
      await new Promise((r) => setTimeout(r, 700));
      const id = `ord${Date.now()}`;
      write(`companies/${cid}/storeOrders/${id}`, { itemId: input.itemId, item: { name: input.itemName || 'Item da loja' }, value: input.value || 0, status: 'pending', invoiceUrl: null, createdAt: Date.now() });
      return { orderId: id, invoiceUrl: null, demo: true };
    },
    /** Financeiro na demonstração: simula o servidor (cobrança no Asaas, cancelar e dar baixa). */
    async financeAction(cid, iid, action, body = {}) {
      await new Promise((r) => setTimeout(r, 500));
      const path = `companies/${cid}/invoices/${iid}`;
      const inv = readDoc(path);
      if (!inv) throw new Error('Fatura não encontrada.');
      if (action === 'cobrar') {
        const c = readDoc(`companies/${cid}`) || {};
        if (!c.cpfCnpj && !c.cnpj) {
          write(path, { syncError: { message: 'Cadastre o CPF ou CNPJ do cliente para cobrar pelo Asaas.', at: Date.now(), attempts: (inv.syncError?.attempts || 0) + 1 } }, { update: true });
          throw new Error('Cadastre o CPF ou CNPJ do cliente para cobrar pelo Asaas.');
        }
        write(path, { asaasPaymentId: `pay_${iid}`, invoiceUrl: 'https://www.asaas.com/i/demonstracao', syncError: DELETE, syncedAt: Date.now() }, { update: true });
        return { invoiceUrl: 'https://www.asaas.com/i/demonstracao' };
      }
      if (action === 'cancelar') { write(path, { status: 'canceled', canceledAt: Date.now(), cancelReason: 'console' }, { update: true }); return { ok: true }; }
      if (action === 'baixa') {
        const c = readDoc(`companies/${cid}`) || {};
        const paidAt = body.paidAt || Date.now();
        const months = Number(inv.months) || 0;
        const paidUntil = months ? nextPaidUntil(c, months, paidAt) : null;
        write(path, { status: 'paid', paidAt, method: body.method || 'Outro', channel: 'Manual', syncError: DELETE }, { update: true });
        write(`companies/${cid}/payments/inv-${iid}`, { amount: inv.amount, months, method: body.method || 'Outro', channel: 'Manual', title: inv.title, kind: inv.kind, invoiceId: iid, paidAt, paidUntil, by: 'Vetta Sistemas' });
        if (paidUntil) write(`companies/${cid}`, { paidUntil, status: 'active' }, { update: true });
        return { ok: true };
      }
      throw new Error('Ação desconhecida.');
    },
    /** Lê, calcula e grava de uma vez (no Firebase, numa transação). `fn(dados)` devolve o que mudar. */
    async transact(path, fn) {
      const patch = fn(readDoc(path) || {});
      if (patch) write(path, patch, { merge: true });
      return patch;
    },
    async batch(ops) {
      for (const o of ops) {
        if (o.op === 'delete') store.delete(o.path);
        else write(o.path, o.data, { merge: o.merge, update: o.op === 'update' });
      }
      notify();
    },

    async claimPairing({ companyId: cid, code, kind, name, unitId = null }) {
      code = normalizePairingCode(code);
      await new Promise((r) => setTimeout(r, 700));
      if (!isValidPairingCode(code)) throw new Error('Código não encontrado. Confira o que aparece na tela.');
      const company = readDoc(`companies/${cid}`);
      if (kind === PAIRING_KIND.SCREEN) {
        const used = readCol(`companies/${cid}/screens`).length;
        if (used >= company.screenLimit) throw new Error(`Seu plano permite ${company.screenLimit} telas. Fale com a Vetta para ampliar.`);
        const seq = (company.screenSeq || 0) + 1;
        const id = newId();
        write(`companies/${cid}/screens/${id}`, {
          code: screenCode(seq), name: name || screenCode(seq), unitId, groupIds: [], orientation: 'landscape',
          orderBoard: ORDER_BOARD_DEFAULTS, deviceUid: `dev-${id}`, platform: 'android', appVersion: '0.1.0',
          pairedAt: NOW, lastSeen: NOW, simulate: 'live',
        });
        write(`companies/${cid}`, { screenSeq: seq, screenCount: (company.screenCount || 0) + 1, screenOp: id }, { update: true });
        return { id };
      }
      const id = `int-${newId()}`;
      write(`companies/${cid}/integrations/${id}`, {
        name: name || 'GerenciaAI', type: 'gerenciaai', unitId, deviceUid: id, pairedAt: NOW, lastSeen: NOW,
      });
      return { id };
    },

    async upload(path, file, onProgress, { signal } = {}) {
      for (let i = 1; i <= 10; i++) {
        await new Promise((r) => setTimeout(r, 80));
        if (signal?.aborted) throw Object.assign(new Error('Envio cancelado.'), { name: 'AbortError' });
        onProgress?.(i / 10);
      }
      return { url: URL.createObjectURL(file) };
    },
    async deleteFile() {},
  };
}
