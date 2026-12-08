// Página pública do sorteio: /sorteio?e={empresa}&s={sorteio}. Uma inscrição por aparelho (id = uid).
import { params, demo, $, show, validId, user, closed, fail, readPublic, writeDoc } from './publico.js';

const cid = params.get('e') || '';
const sid = params.get('s') || '';
const form = $('[data-form]');
const mine = () => `vx-sorteio:${cid}:${sid}`;

async function load() {
  let r;
  if (demo) r = { title: 'Sorteio de Natal', prize: 'Uma cesta de Natal', companyName: 'Padaria Boa Massa', allowJoin: true };
  else {
    if (!validId(cid) || !validId(sid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da TV.', 'Link incompleto');
    try { r = await readPublic(cid, 'raffles', sid); } catch { return closed('Não foi possível abrir o sorteio. Confira a internet.', 'Sem conexão'); }
    if (!r) return closed('Este sorteio não existe mais.', 'Sorteio encerrado');
  }
  $('[data-store]').textContent = r.companyName || 'Sorteio';
  $('[data-title]').textContent = r.title || 'Sorteio';
  $('[data-prize]').textContent = r.prize ? `Prêmio: ${r.prize}` : '';
  document.title = `${r.title || 'Sorteio'} | ${r.companyName || 'Vértice'}`;
  if (r.allowJoin === false) return closed('As inscrições estão fechadas.', 'Inscrições fechadas');
  if (localStorage.getItem(mine())) { $('[data-done-text]').textContent = `Você já está inscrito como ${localStorage.getItem(mine())}. Boa sorte!`; return show('done'); }
  if (!demo) user().catch(() => {});
  show('form');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = String(new FormData(form).get('name') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (name.length < 2) return fail('Escreva seu nome.');
  const btn = form.querySelector('button');
  btn.disabled = true; btn.textContent = 'Enviando…';
  try {
    if (!demo) { const u = await user(); await writeDoc(['companies', cid, 'raffles', sid, 'entries', u.uid], { name }); }
    try { localStorage.setItem(mine(), name); } catch { /* sem storage */ }
    $('[data-done-text]').textContent = `Pronto, ${name.split(' ')[0]}! Fique de olho na TV na hora do sorteio.`;
    show('done');
  } catch (err) {
    fail(err.code === 'permission-denied' ? 'Você já está inscrito neste sorteio, ou as inscrições fecharam.' : 'Não foi possível enviar. Confira a internet e tente de novo.');
    btn.disabled = false; btn.textContent = 'Quero participar';
  }
});

load();
