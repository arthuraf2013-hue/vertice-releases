// Senha pelo celular: /fila?e={empresa}&f={fila}. O servidor dá o número e avisa pelo WhatsApp.
import { params, demo, SERVER, $, show, validId, user, closed, fail } from './publico.js';

const cid = params.get('e') || '';
const fid = params.get('f') || '';
const form = $('[data-form]');
let prefix = null;
let poll = null;
const api = async (method, path, body) => {
  const token = await (await user()).getIdToken();
  const res = await fetch(`${SERVER}/v1/x/fila/${encodeURIComponent(cid)}/${encodeURIComponent(fid)}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || 'Não deu certo agora.'); e.status = res.status; throw e; }
  return j;
};
const TEXT = { waiting: (a) => `${a} ${a === 1 ? 'pessoa' : 'pessoas'} na sua frente`, soon: (a) => (a === 0 ? 'Você é o próximo! Fique perto do atendimento.' : `Está chegando: faltam ${a}`), called: () => 'Sua senha foi chamada!', missed: () => 'Sua senha já passou. Fale com o atendimento.' };

function render(t) {
  $('[data-code]').textContent = t.label;
  const st = $('[data-state]');
  st.textContent = (TEXT[t.state] || TEXT.waiting)(t.ahead ?? 0) + (t.state === 'called' && t.counter ? ` Vá ao ${t.counter}.` : '');
  st.className = `fl-state is-${t.state}`;
  $('[data-now]').textContent = t.now ? `Chamando agora: ${t.now}` : '';
  $('[data-wa]').textContent = t.whatsapp ? 'Também avisamos no seu WhatsApp.' : 'Deixe esta página aberta para acompanhar.';
  show('done');
  if (t.state === 'called' && navigator.vibrate) navigator.vibrate([300, 150, 300]);
}

async function follow() {
  clearInterval(poll);
  const tick = async () => {
    try { render(demo ? { label: 'A024', state: 'soon', ahead: 1, now: 'A022', whatsapp: true } : await api('GET', '/minha')); } catch (e) { if (e.status === 404) show('form'); }
  };
  await tick();
  poll = setInterval(tick, 8000);
}

async function load() {
  let q;
  if (demo) q = { title: 'Clínica Boa Saúde', companyName: 'Clínica Boa Saúde', types: [{ prefix: 'A', label: 'Normal' }, { prefix: 'P', label: 'Preferencial' }] };
  else {
    if (!validId(cid) || !validId(fid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.', 'Link incompleto');
    try {
      const res = await fetch(`${SERVER}/v1/x/fila/${encodeURIComponent(cid)}/${encodeURIComponent(fid)}`);
      q = await res.json();
      if (!res.ok) return closed(q.error || 'Esta fila não aceita senha pelo celular.', 'Fila indisponível');
    } catch { return closed('Não foi possível abrir a fila. Confira a internet.', 'Sem conexão'); }
  }
  $('[data-store]').textContent = q.companyName || 'Fila';
  $('[data-title]').textContent = 'Tire sua senha';
  const box = $('[data-types]');
  box.replaceChildren(...q.types.map((t, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'vt-opt'; b.setAttribute('role', 'radio'); b.setAttribute('aria-pressed', String(i === 0));
    const dot = document.createElement('span'); dot.className = 'vt-dot';
    const tx = document.createElement('span'); tx.textContent = `${t.label} (${t.prefix})`;
    b.append(dot, tx);
    b.addEventListener('click', () => { prefix = t.prefix; box.querySelectorAll('.vt-opt').forEach((x, j) => x.setAttribute('aria-pressed', String(j === i))); });
    return b;
  }));
  prefix = q.types[0]?.prefix;
  if (!demo) { try { const t = await api('GET', '/minha'); if (t.state === 'waiting' || t.state === 'soon') return follow(); } catch { /* sem senha ainda */ } }
  show('form');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Tirando…'; $('[data-error]').hidden = true;
  try {
    if (!demo) await api('POST', '', { prefix, phone: String(new FormData(form).get('phone') || '') });
    await follow();
  } catch (err) {
    fail(err.message);
  } finally { btn.disabled = false; btn.textContent = 'Tirar senha'; }
});

load();
