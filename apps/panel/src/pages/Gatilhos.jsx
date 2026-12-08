// Gatilhos de uma mídia: ela só entra na TV quando o clima, uma planilha, a posição do veículo ou o
// horário de pico confirmam. E "mais vezes no pico": entra duas vezes por volta nas horas de movimento.
import { useState } from 'react';
import { TRIGGER_KINDS, TRIGGER_OPS, normalizeTrigger, triggerLabel } from '@vertice/shared';
import { Button, Input, Select, Toggle, Segmented, IconButton } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const NEW = {
  rain: { kind: 'rain' }, dry: { kind: 'dry' }, hot: { kind: 'hot', temp: 28 }, cold: { kind: 'cold', temp: 20 },
  sheet: { kind: 'sheet', url: '', cell: 'B2', op: '<', value: '' }, area: { kind: 'area', lat: null, lng: null, radiusM: 1500, label: '' }, peak: { kind: 'peak' },
};

const TAG = { rain: 'Chuva', dry: 'Sem chuva', hot: 'Calor', cold: 'Frio', sheet: 'Planilha', area: 'Área', peak: 'Pico' };

export const triggersInitial = (m) => ({
  when: Array.isArray(m?.when) ? m.when : [],
  whenMode: m?.whenMode === 'any' ? 'any' : 'all',
  boost: !!m?.boost,
});

/** Problema que impede salvar, ou ''. */
export function triggersProblem(f) {
  for (const t of f.when) {
    if (t.kind === 'sheet' && (!t.url?.trim() || !t.cell?.trim())) return 'Gatilho de planilha: cole o link e diga a célula.';
    if (t.kind === 'area' && (t.lat == null || t.lng == null)) return 'Gatilho de área: busque o bairro ou o endereço.';
  }
  return '';
}

export const triggersPatch = (f) => ({ when: f.when.map(normalizeTrigger).filter(Boolean), whenMode: f.whenMode, boost: !!f.boost });

function AreaSearch({ t, set }) {
  const [q, setQ] = useState(t.label || '');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br&accept-language=pt-BR&q=${encodeURIComponent(q.trim())}`)).json();
      setRes((j || []).map((r) => ({ label: String(r.display_name || '').split(',').slice(0, 3).join(',').trim(), lat: Number(r.lat), lng: Number(r.lon) })));
    } catch {
      setRes([]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <form className="vx-inline-search" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <input className="vx-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bairro, rua ou ponto (ex.: Boa Viagem, Recife)" aria-label="Buscar área" />
        <Button type="submit" icon="search" loading={busy}>Buscar</Button>
      </form>
      {res && (
        <div className="vx-chips">
          {res.length ? res.map((r) => (
            <button key={`${r.lat},${r.lng}`} type="button" className={`vx-chip-btn ${t.lat === r.lat && t.lng === r.lng ? 'is-on' : ''}`} onClick={() => set({ lat: r.lat, lng: r.lng, label: r.label.split(',')[0] })}>{r.label}</button>
          )) : <span className="vx-faint">Nada encontrado (ou sem internet).</span>}
        </div>
      )}
      <Select label="Raio" value={String(t.radiusM)} onChange={(e) => set({ radiusM: Number(e.target.value) })}
        options={[300, 500, 1000, 1500, 2000, 3000, 5000, 10000].map((m) => ({ value: String(m), label: m >= 1000 ? `${m / 1000} km` : `${m} m` }))} />
    </>
  );
}

export function TriggerFields({ f, set, peakKnown = true }) {
  const [adding, setAdding] = useState('');
  const patch = (i, p) => set({ when: f.when.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  return (
    <div className="vx-mset-block vx-gat">
      <div className="vx-gat-head">
        <strong><Icon name="bolt" /> Gatilhos</strong>
        <span className="vx-help">A mídia só entra na TV quando a condição for verdadeira. Sem o dado (sem internet ou sem GPS), ela fica de fora.</span>
      </div>
      {f.when.map((t, i) => (
        <div key={i} className="vx-gat-item">
          <div className="vx-gat-row">
            <span className="vx-gat-tag">{TAG[t.kind]}</span>
            <span className="vx-gat-desc">{normalizeTrigger(t) ? triggerLabel(t) : 'Complete o gatilho'}</span>
            <IconButton icon="trash" label="Tirar gatilho" variant="danger" onClick={() => set({ when: f.when.filter((_, j) => j !== i) })} />
          </div>
          {(t.kind === 'hot' || t.kind === 'cold') && (
            <Input label={t.kind === 'hot' ? 'Acima de (°C)' : 'Abaixo de (°C)'} type="number" value={String(t.temp)} onChange={(e) => patch(i, { temp: Number(e.target.value) })} />
          )}
          {t.kind === 'sheet' && (
            <>
              <Input label="Link da planilha (Google Planilhas publicada ou CSV)" value={t.url} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => patch(i, { url: e.target.value })} />
              <div className="vx-form-row">
                <Input label="Célula" value={t.cell} maxLength={6} onChange={(e) => patch(i, { cell: e.target.value.toUpperCase() })} />
                <Select label="Quando for" value={t.op} onChange={(e) => patch(i, { op: e.target.value })} options={Object.entries(TRIGGER_OPS).map(([value, label]) => ({ value, label }))} />
                <Input label="Valor" value={t.value} placeholder="10 ou Sim" onChange={(e) => patch(i, { value: e.target.value })} />
              </div>
              <p className="vx-help">Ex.: estoque em B2 menor que 10 → mostra "últimas unidades"; placar em C3 igual a "Gol" → mostra a comemoração.</p>
            </>
          )}
          {t.kind === 'area' && <AreaSearch t={t} set={(p) => patch(i, p)} />}
          {t.kind === 'peak' && !peakKnown && <p className="vx-help">Defina as horas de pico em Telas › Densidade (botão "Usar como horário de pico").</p>}
        </div>
      ))}
      <div className="vx-gat-add">
        <Select label="Adicionar gatilho" value={adding} onChange={(e) => { const k = e.target.value; if (k) set({ when: [...f.when, { ...NEW[k] }].slice(0, 4) }); setAdding(''); }}
          options={[{ value: '', label: f.when.length >= 4 ? 'Até 4 gatilhos' : 'Escolha…' }, ...(f.when.length >= 4 ? [] : Object.entries(TRIGGER_KINDS).map(([value, label]) => ({ value, label: label.replace(/:.*$/, '') })))]} />
      </div>
      {f.when.length > 1 && (
        <Segmented label="Precisa" value={f.whenMode} onChange={(whenMode) => set({ whenMode })} options={[{ value: 'all', label: 'Todos valerem' }, { value: 'any', label: 'Qualquer um valer' }]} />
      )}
      <Toggle label="Mais vezes no horário de pico" help="Nas horas de mais movimento da tela (Densidade), esta mídia passa duas vezes por volta." checked={f.boost} onChange={(boost) => set({ boost })} />
    </div>
  );
}
