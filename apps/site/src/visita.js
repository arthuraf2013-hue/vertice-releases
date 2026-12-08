// Check-in de visitantes: /visita?e={empresa}&v={recepção}. Um check-in por aparelho e por dia.
import { params, demo, $, show, validId, user, closed, fail, readPublic, writeDoc, dayKey } from './publico.js';

const cid = params.get('e') || '';
const vid = params.get('v') || '';
const form = $('[data-form]');

async function load() {
  let d;
  if (demo) d = { title: 'Check-in', companyName: 'Construtora Recife', hosts: ['Recepção', 'Comercial', 'Financeiro'], open: true };
  else {
    if (!validId(cid) || !validId(vid)) return closed('Link incompleto. Aponte a câmera de novo para o QR Code da recepção.', 'Link incompleto');
    try { d = await readPublic(cid, 'visitorDesks', vid); } catch { return closed('Não foi possível abrir o check-in. Confira a internet.', 'Sem conexão'); }
    if (!d) return closed('Este check-in não existe mais.', 'Check-in encerrado');
  }
  $('[data-store]').textContent = d.companyName || 'Recepção';
  $('[data-title]').textContent = d.title || 'Check-in';
  if (d.open === false) return closed('Fale com a recepção.', 'Check-in fechado');
  $('[data-hosts]').replaceChildren(...(d.hosts || []).map((h) => { const o = document.createElement('option'); o.value = h; return o; }));
  if (!demo) user().catch(() => {});
  show('form');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(form);
  const clean = (k, n) => String(f.get(k) || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const data = { name: clean('name', 50), company: clean('company', 50), host: clean('host', 50) };
  if (data.name.length < 2) return fail('Escreva seu nome.');
  const btn = form.querySelector('button');
  btn.disabled = true; btn.textContent = 'Enviando…';
  try {
    const day = dayKey();
    if (!demo) { const u = await user(); await writeDoc(['companies', cid, 'visitors', `${day}_${u.uid}`], { ...data, day, deskId: vid }); }
    $('[data-done-text]').textContent = `Bem-vindo, ${data.name.split(' ')[0]}! Seu nome aparece na TV da recepção. Aguarde que já vamos te atender.`;
    show('done');
  } catch (err) {
    fail(err.code === 'permission-denied' ? 'Você já fez check-in hoje por este aparelho. Fale com a recepção.' : 'Não foi possível enviar. Confira a internet e tente de novo.');
    btn.disabled = false; btn.textContent = 'Fazer check-in';
  }
});

load();
