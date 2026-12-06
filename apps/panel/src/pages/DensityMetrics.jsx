// Densidade de pessoas: configuração da empresa, métricas da área medida, movimento em volta de
// cada unidade e veículo, áreas salvas para comparar e calibração com uma contagem real.
import { useMemo, useState } from 'react';
import {
  DENSITY_KINDS, DENSITY_CELLS, DENSITY_WEIGHTS, normalizeDensityConfig, areaMetrics,
  pointExposure, calibrationFactor, densityLevel, peopleAt, cellDaily, trackExposure,
} from '@vertice/shared';
import { useDoc, useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { Button, Card, Modal, Input, Select, Toggle, Segmented, Table, IconButton, useToast, useConfirm } from '../ui/kit.jsx';
import { downloadCsv } from '../ui/download.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('pt-BR');
const hh = (h) => `${String(h).padStart(2, '0')}h`;
const DIAS = [{ value: 1, label: 'Dia útil' }, { value: 6, label: 'Sábado' }, { value: 0, label: 'Domingo' }];
const kindLabel = (k) => DENSITY_KINDS.find((x) => x.key === k)?.label || '—';

/** Configuração da empresa (companies/{c}/densidadeConfig/padrao), já normalizada. */
export function useDensityConfig(base) {
  const doc = useDoc(base ? `${base}/densidadeConfig/padrao` : null);
  const cfg = useMemo(() => ({ ...normalizeDensityConfig(doc || {}), calibration: doc?.calibration || null }), [doc]);
  const save = (next, by) => api.set(`${base}/densidadeConfig/padrao`, {
    ...normalizeDensityConfig(next), ...(next.calibration ? { calibration: next.calibration } : {}), updatedAt: api.NOW, by: by || '',
  });
  return { cfg, raw: doc, save, loaded: doc !== undefined };
}

/* ---------- Gráfico das horas ---------- */

/** Pessoas por hora na área (barras), com o horário de anúncio marcado e a hora escolhida em destaque. */
function HourChart({ hourly, hora, from, to, onPick }) {
  const [hover, setHover] = useState(null);
  const W = 720; const H = 190; const L = 46; const B = 24; const T = 10;
  const max = Math.max(1, ...hourly);
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); const m = max / p; return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
  const bw = (W - L) / 24;
  const y = (v) => T + (H - T - B) * (1 - v / nice);
  const show = hover ?? hora;
  return (
    <div className="vx-dm-chart">
      <div className="vx-dm-chart-head">
        <b>{hh(show)}</b> · ≈ {fmt(hourly[show])} pessoas na área{show >= from && show < to ? '' : ' · fora do horário de anúncio'}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pessoas por hora na área" onMouseLeave={() => setHover(null)}>
        <rect x={L + from * bw} y={T} width={(to - from) * bw} height={H - T - B} className="vx-dm-window" />
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W} y1={y(nice * f)} y2={y(nice * f)} className="vx-dm-grid" />
            <text x={L - 6} y={y(nice * f) + 4} textAnchor="end" className="vx-dm-axis">{fmt(nice * f)}</text>
          </g>
        ))}
        {hourly.map((v, h) => {
          const top = y(v); const x = L + h * bw + 2; const w = bw - 4; const hgt = Math.max(0, H - B - top);
          const r = Math.min(4, w / 2, hgt);
          return (
            <g key={h} onMouseEnter={() => setHover(h)} onClick={() => onPick?.(h)} style={{ cursor: 'pointer' }}>
              <rect x={L + h * bw} y={T} width={bw} height={H - T - B} fill="transparent" />
              {hgt > 0 && <path d={`M${x},${H - B} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - B} Z`} className={`vx-dm-bar${h === hora ? ' is-sel' : ''}${h === hover ? ' is-hover' : ''}`} />}
              {h % 3 === 0 && <text x={L + h * bw + bw / 2} y={H - 6} textAnchor="middle" className="vx-dm-axis">{hh(h)}</text>}
            </g>
          );
        })}
      </svg>
      <div className="vx-dm-chart-foot"><i className="vx-dm-swatch" /> Horário de anúncio ({hh(from)} às {hh(to % 24)}) · clique numa barra para ver o mapa naquela hora</div>
    </div>
  );
}

/* ---------- Painel de métricas ---------- */

export function DensityMetrics({
  cells, cfg, bbox, dia, setDia, hora, setHora, units, screens, live, fonte, onFocus, onOpenArea, base, canEdit, userName,
}) {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const areas = useCol(base ? `${base}/densidadeAreas` : null);
  const [saving, setSaving] = useState(null);
  const diaBase = dia === 0 || dia === 6 ? dia : 1;
  const m = useMemo(() => areaMetrics(cells, cfg, bbox, diaBase), [cells, cfg, bbox, diaBase]);

  // Movimento em volta de cada unidade marcada no mapa (dentro da área medida).
  const unitRows = useMemo(() => units.filter((u) => u.geo?.lat != null).map((u) => {
    const e = pointExposure(cells, u.geo.lat, u.geo.lon, cfg.radiusM, diaBase, hora);
    if (!e) return null;
    const n = (screens || []).filter((s) => s.unitId === u.id).length;
    return { id: u.id, name: u.name, screens: n, lat: u.geo.lat, lng: u.geo.lon, ...e, level: densityLevel(e.pphNow, cfg.levels) };
  }).filter(Boolean), [units, screens, cells, cfg, diaBase, hora]);

  const vehicleRows = useMemo(() => (screens || []).filter((s) => s.tracking?.on).map((s) => {
    const d = live[s.id] || {};
    const pts = d.points || [];
    return { id: s.id, name: s.vehicle?.plate ? `${s.name} · ${s.vehicle.plate}` : s.name, people: pts.length > 1 ? trackExposure(pts, cells) : null, points: pts.length };
  }), [screens, live, cells]);

  const exportCells = () => downloadCsv(`densidade-quadrados-${new Date().toISOString().slice(0, 10)}.csv`, cells.map((c) => {
    let ph = 0; let pv = 0;
    for (let h = 0; h < 24; h++) { const v = peopleAt(c, h, diaBase); if (v > pv) { pv = v; ph = h; } }
    return { ...c, util: cellDaily(c, 1), sab: cellDaily(c, 6), dom: cellDaily(c, 0), ph, pv };
  }), [
    { label: 'Latitude', value: (r) => r.lat.toFixed(5) }, { label: 'Longitude', value: (r) => r.lng.toFixed(5) },
    { label: 'Pessoas/dia (dia útil)', value: (r) => Math.round(r.util) }, { label: 'Pessoas/dia (sábado)', value: (r) => Math.round(r.sab) },
    { label: 'Pessoas/dia (domingo)', value: (r) => Math.round(r.dom) }, { label: 'Hora de pico', value: (r) => hh(r.ph) }, { label: 'Pessoas/h no pico', value: (r) => r.pv },
    ...DENSITY_KINDS.map((k) => ({ label: k.label, value: (r) => r.counts?.[k.key] || 0 })),
  ]);
  const exportResumo = () => downloadCsv(`densidade-resumo-${new Date().toISOString().slice(0, 10)}.csv`, [
    ...m.hourly.map((v, h) => ({ a: 'Pessoas por hora', b: hh(h), c: v })),
    ...m.byKind.map((k) => ({ a: 'Origem do movimento', b: k.label, c: k.people })),
    ...unitRows.map((u) => ({ a: `Unidade (raio de ${cfg.radiusM} m)`, b: u.name, c: u.perDay })),
  ], [{ label: 'Tipo', value: 'a' }, { label: 'Item', value: 'b' }, { label: `Pessoas (${DIAS.find((d) => d.value === diaBase).label.toLowerCase()})`, value: 'c' }]);

  const saveArea = async (name) => {
    const util = areaMetrics(cells, cfg, bbox, 1);
    const snapshot = { util: m.perDay.util, sab: m.perDay.sab, dom: m.perDay.dom, peakHour: util.peakHour, peakPph: util.peakPph, cells: m.cells, areaKm2: m.areaKm2, measuredAt: fonte?.at || Date.now() };
    await api.add(`${base}/densidadeAreas`, { name: name.trim().slice(0, 60), bbox, snapshot, createdAt: api.NOW, updatedAt: api.NOW, by: userName || '' });
    toast(`Área "${name.trim()}" salva.`);
  };
  const delArea = async (a) => {
    if (!(await confirm({ title: `Apagar a área "${a.name}"?`, message: 'Só tira da lista. A medição guardada continua valendo para o mapa.', confirmLabel: 'Apagar', danger: true }))) return;
    await api.remove(`${base}/densidadeAreas/${a.id}`);
  };

  const pior = Math.max(1, ...m.byKind.map((k) => k.people));
  return (
    <section className="vx-dm" aria-label="Métricas da área">
      <div className="vx-dm-head">
        <div>
          <h2>Métricas da área</h2>
          <p className="vx-help">Estimativa pelo que existe no lugar e pela hora do dia{cfg.factor !== 1 ? `, com calibração ×${String(cfg.factor).replace('.', ',')}` : ''}. Quadrados de {cfg.cellM} m.</p>
        </div>
        <div className="vx-dm-actions">
          <Segmented options={DIAS} value={diaBase} onChange={setDia} />
          <Button size="sm" icon="download" onClick={exportResumo}>Resumo (CSV)</Button>
          <Button size="sm" icon="download" onClick={exportCells}>Quadrados (CSV)</Button>
          {canEdit && <Button size="sm" icon="pin" onClick={() => setSaving('')}>Salvar área</Button>}
        </div>
      </div>

      <div className="vx-dm-kpis">
        <div className="vx-dm-kpi"><span>Pessoas por dia</span><b>{fmt(m.today)}</b><small>{DIAS.find((d) => d.value === diaBase).label.toLowerCase()} · {fmt(m.perKm2)}/km²</small></div>
        <div className="vx-dm-kpi"><span>Pico</span><b>{hh(m.peakHour)}</b><small>≈ {fmt(m.peakPph)} pessoas/h na área</small></div>
        <div className="vx-dm-kpi"><span>No horário de anúncio</span><b>{Math.round(m.windowShare * 100)}%</b><small>{fmt(m.inWindow)} pessoas entre {hh(cfg.from)} e {hh(cfg.to % 24)}</small></div>
        <div className="vx-dm-kpi"><span>Fim de semana</span><b>{m.perDay.util ? `${Math.round(((m.perDay.sab + m.perDay.dom) / 2 / m.perDay.util) * 100)}%` : '—'}</b><small>do movimento do dia útil (sáb {fmt(m.perDay.sab)} · dom {fmt(m.perDay.dom)})</small></div>
        <div className="vx-dm-kpi"><span>Área medida</span><b>{m.areaKm2 != null ? `${String(m.areaKm2).replace('.', ',')} km²` : '—'}</b><small>{fmt(m.cells)} quadrados com movimento</small></div>
      </div>

      <div className="vx-dm-grid2">
        <Card title="Pessoas por hora" icon="chart">
          <HourChart hourly={m.hourly} hora={hora} from={cfg.from} to={cfg.to} onPick={setHora} />
        </Card>
        <Card title="Melhores horários para anunciar" icon="clock">
          <ol className="vx-dm-windows">
            {m.windows.map((w, i) => (
              <li key={w.from}>
                <span className="vx-dm-rank">{i + 1}</span>
                <div><b>{hh(w.from)} às {hh(w.to % 24)}</b><small>≈ {fmt(w.people)} pessoas na área</small></div>
                <Button size="sm" variant="ghost" onClick={() => setHora(w.from)}>Ver</Button>
              </li>
            ))}
          </ol>
          <p className="vx-help">Janelas de 2 horas dentro do horário de anúncio ({hh(cfg.from)} às {hh(cfg.to % 24)}), em {DIAS.find((d) => d.value === diaBase).label.toLowerCase()}.</p>
          <div className="vx-dm-levels">
            {[['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta'], ['muito-alta', 'Muito alta']].map(([k, l]) => {
              const lv = densityLevel({ baixa: 0, media: cfg.levels.media, alta: cfg.levels.alta, 'muito-alta': cfg.levels.muitoAlta }[k], cfg.levels);
              return <span key={k}><i style={{ background: lv.color }} />{l}: <b>{m.levels[k]}</b></span>;
            })}
          </div>
          <p className="vx-help">Quadrados em cada faixa no pico ({hh(m.peakHour)}).</p>
        </Card>
      </div>

      <div className="vx-dm-grid2">
        <Card title="O que traz o movimento" icon="layers">
          <ul className="vx-dm-kinds">
            {m.byKind.map((k) => (
              <li key={k.key}>
                <span className="vx-dm-kind-name">{k.label}<small>{fmt(k.count)} no mapa</small></span>
                <span className="vx-dm-kind-bar"><i style={{ width: `${(k.people / pior) * 100}%` }} /></span>
                <span className="vx-dm-kind-val">{Math.round(k.share * 100)}%<small>{fmt(k.people)}</small></span>
              </li>
            ))}
          </ul>
          {cfg.off.length > 0 && <p className="vx-help">Fora da conta (configuração): {cfg.off.map(kindLabel).join(', ')}.</p>}
        </Card>
        <Card title="Onde tem mais gente" icon="pin">
          <Table
            rowKey={(r) => `${r.lat},${r.lng}`}
            onRowClick={(r) => onFocus?.(r)}
            columns={[
              { key: 'i', label: '#', render: (r) => m.top.indexOf(r) + 1, width: 30 },
              { key: 'main', label: 'Principal', render: (r) => kindLabel(r.main) },
              { key: 'daily', label: 'Pessoas/dia', align: 'right', render: (r) => fmt(r.daily) },
              { key: 'peak', label: 'Pico', align: 'right', render: (r) => `${hh(r.peakHour)} · ${fmt(r.peakPph)}/h` },
            ]}
            rows={m.top}
          />
          <p className="vx-help">Clique numa linha para ir ao quadrado no mapa.</p>
        </Card>
      </div>

      <Card title={`Suas unidades na área (raio de ${cfg.radiusM} m)`} icon="building">
        {unitRows.length ? (
          <Table
            defaultSort={{ key: 'perDay', dir: 'desc' }}
            onRowClick={(r) => onFocus?.(r)}
            columns={[
              { key: 'name', label: 'Unidade', sort: (r) => r.name, render: (r) => <b>{r.name}</b> },
              { key: 'screens', label: 'Telas', align: 'right', sort: (r) => r.screens },
              { key: 'perDay', label: 'Pessoas/dia', align: 'right', sort: (r) => r.perDay, sortFirst: 'desc', render: (r) => fmt(r.perDay) },
              { key: 'now', label: `Às ${hh(hora)}`, align: 'right', sort: (r) => r.pphNow, sortFirst: 'desc', render: (r) => <span className="vx-dm-lv"><i style={{ background: r.level.color }} />{fmt(r.pphNow)}/h</span> },
              { key: 'peak', label: 'Pico', align: 'right', sort: (r) => r.peakPph, sortFirst: 'desc', render: (r) => `${hh(r.peakHour)} · ${fmt(r.peakPph)}/h` },
              { key: 'por', label: 'Por tela/dia', align: 'right', sort: (r) => (r.screens ? r.perDay / r.screens : 0), sortFirst: 'desc', render: (r) => (r.screens ? fmt(r.perDay / r.screens) : '—') },
            ]}
            rows={unitRows}
          />
        ) : <p className="vx-help">Nenhuma unidade marcada dentro da área medida. Meça a área onde ficam as suas lojas.</p>}
        {vehicleRows.length > 0 && (
          <>
            <h4 className="vx-dm-sub">Telas em veículos — pessoas cruzadas hoje</h4>
            <Table
              columns={[
                { key: 'name', label: 'Veículo', render: (r) => <b>{r.name}</b> },
                { key: 'people', label: 'Pessoas cruzadas', align: 'right', render: (r) => (r.people == null ? <span className="vx-faint">sem trajeto hoje</span> : `≈ ${fmt(r.people)}`) },
                { key: 'points', label: 'Pontos do trajeto', align: 'right' },
              ]}
              rows={vehicleRows}
            />
          </>
        )}
      </Card>

      <Card title="Áreas salvas" icon="map">
        {areas?.length ? (
          <Table
            defaultSort={{ key: 'util', dir: 'desc' }}
            columns={[
              { key: 'name', label: 'Área', sort: (r) => r.name, render: (r) => <b>{r.name}</b> },
              { key: 'util', label: 'Dia útil', align: 'right', sort: (r) => r.snapshot?.util || 0, sortFirst: 'desc', render: (r) => fmt(r.snapshot?.util) },
              { key: 'sab', label: 'Sábado', align: 'right', sort: (r) => r.snapshot?.sab || 0, sortFirst: 'desc', render: (r) => fmt(r.snapshot?.sab) },
              { key: 'dom', label: 'Domingo', align: 'right', sort: (r) => r.snapshot?.dom || 0, sortFirst: 'desc', render: (r) => fmt(r.snapshot?.dom) },
              { key: 'pico', label: 'Pico', align: 'right', render: (r) => (r.snapshot?.peakHour != null ? `${hh(r.snapshot.peakHour)} · ${fmt(r.snapshot.peakPph)}/h` : '—') },
              { key: 'km', label: 'Por km²', align: 'right', sort: (r) => (r.snapshot?.areaKm2 ? r.snapshot.util / r.snapshot.areaKm2 : 0), sortFirst: 'desc', render: (r) => (r.snapshot?.areaKm2 ? fmt(r.snapshot.util / r.snapshot.areaKm2) : '—') },
              { key: 'when', label: 'Medida em', render: (r) => (r.snapshot?.measuredAt ? new Date(r.snapshot.measuredAt).toLocaleDateString('pt-BR') : '—') },
              { key: 'act', label: '', render: (r) => (
                <div className="vx-row-actions">
                  <Button size="sm" icon="search" onClick={() => onOpenArea(r)}>Abrir</Button>
                  {canEdit && <IconButton icon="trash" label="Apagar" variant="ghost" onClick={() => delArea(r)} />}
                </div>
              ) },
            ]}
            rows={areas}
          />
        ) : <p className="vx-help">Salve as áreas que você vende ou acompanha (um bairro, um corredor de ônibus, o entorno de um cliente) para comparar o movimento entre elas e medir de novo com um clique.</p>}
      </Card>

      {confirmDialog}
      <Modal open={saving !== null} onClose={() => setSaving(null)} title="Salvar área" icon="pin" width={440}
        footer={<><Button variant="ghost" onClick={() => setSaving(null)}>Cancelar</Button><Button variant="primary" disabled={!saving?.trim()} onClick={async () => { await saveArea(saving); setSaving(null); }}>Salvar</Button></>}>
        <Input label="Nome da área" placeholder="Ex.: Boa Viagem — Av. Conselheiro Aguiar" value={saving || ''} maxLength={60} autoFocus onChange={(e) => setSaving(e.target.value)} />
        <p className="vx-help">Guarda o retângulo medido e o resumo de hoje ({fmt(m.perDay.util)} pessoas num dia útil).</p>
      </Modal>
    </section>
  );
}

/* ---------- Configuração ---------- */

export function DensityConfigModal({ open, onClose, cfg, onSave, canEdit, cells, units, dia }) {
  const toast = useToast();
  const [d, setD] = useState(cfg);
  const [cal, setCal] = useState({ unit: '', hour: 12, dow: dia === 0 || dia === 6 ? dia : 1, counted: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setD((x) => ({ ...x, ...patch }));
  // Abre sempre com a configuração atual.
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) { setLastOpen(true); setD(cfg); setCal((c) => ({ ...c, dow: dia === 0 || dia === 6 ? dia : 1 })); }
  if (!open && lastOpen) setLastOpen(false);

  const placed = units.filter((u) => u.geo?.lat != null);
  const calUnit = placed.find((u) => u.id === cal.unit);
  const est = calUnit ? pointExposure(cells, calUnit.geo.lat, calUnit.geo.lon, d.radiusM, cal.dow, cal.hour) : null;
  const novo = est && Number(cal.counted) > 0 ? calibrationFactor(est.pphNow, Number(cal.counted), cfg.factor) : null;

  const salvar = async () => {
    setBusy(true);
    try { await onSave(d); toast('Configuração da densidade salva para a equipe.'); onClose(); } catch (e) { toast(e.message); } finally { setBusy(false); }
  };
  const ro = !canEdit;
  return (
    <Modal open={open} onClose={onClose} title="Configurar densidade de pessoas" icon="sliders" width={680}
      subtitle="Vale para toda a equipe. Mudar a configuração não precisa medir de novo."
      footer={<>
        <Button variant="ghost" onClick={() => setD(normalizeDensityConfig({}))} disabled={ro}>Voltar ao padrão</Button>
        <span style={{ flex: 1 }} />
        <Button variant="ghost" onClick={onClose}>Fechar</Button>
        {canEdit && <Button variant="primary" loading={busy} onClick={salvar}>Salvar</Button>}
      </>}>
      {ro && <p className="vx-help vx-warn-text">Só quem edita pode mudar a configuração.</p>}
      <div className="vx-dc-sec">
        <h4>Mapa</h4>
        <Segmented label="Tamanho do quadrado" options={DENSITY_CELLS.map((c) => ({ value: c, label: `${c} m` }))} value={d.cellM} onChange={(v) => !ro && set({ cellM: v })} />
        <label className="vx-dens-hora"><span>Intensidade das cores: <b>{Math.round(d.opacity * 100)}%</b></span>
          <input type="range" min="10" max="80" value={Math.round(d.opacity * 100)} disabled={ro} onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} /></label>
        <div className="vx-dc-row">
          <Input label="Média a partir de (pessoas/h)" type="number" min="1" value={d.levels.media} disabled={ro} onChange={(e) => set({ levels: { ...d.levels, media: Number(e.target.value) } })} />
          <Input label="Alta a partir de" type="number" min="2" value={d.levels.alta} disabled={ro} onChange={(e) => set({ levels: { ...d.levels, alta: Number(e.target.value) } })} />
          <Input label="Muito alta a partir de" type="number" min="3" value={d.levels.muitoAlta} disabled={ro} onChange={(e) => set({ levels: { ...d.levels, muitoAlta: Number(e.target.value) } })} />
        </div>
      </div>
      <div className="vx-dc-sec">
        <h4>Métricas</h4>
        <div className="vx-dc-row">
          <Select label="Anúncios a partir de" value={d.from} disabled={ro} options={Array.from({ length: 24 }, (_, h) => ({ value: h, label: hh(h) }))} onChange={(e) => set({ from: Number(e.target.value) })} />
          <Select label="Até" value={d.to} disabled={ro} options={Array.from({ length: 24 }, (_, h) => ({ value: h + 1, label: hh((h + 1) % 24) }))} onChange={(e) => set({ to: Number(e.target.value) })} />
          <Input label="Raio em volta das unidades (m)" type="number" min="50" max="2000" step="50" value={d.radiusM} disabled={ro} onChange={(e) => set({ radiusM: Number(e.target.value) })} />
        </div>
      </div>
      <div className="vx-dc-sec">
        <h4>O que entra na conta</h4>
        <p className="vx-help">Pessoas por dia que cada lugar costuma trazer num dia útil. Desligue o que não interessa (ex.: escolas para um anunciante de bebida).</p>
        <ul className="vx-dc-kinds">
          {DENSITY_KINDS.map((k) => (
            <li key={k.key}>
              <Toggle label={k.label} checked={!d.off.includes(k.key)} disabled={ro} onChange={(on) => set({ off: on ? d.off.filter((x) => x !== k.key) : [...d.off, k.key] })} />
              <Input type="number" min="0" max="5000" aria-label={`Pessoas por dia por ${k.unit}`} value={d.weights[k.key]} disabled={ro || d.off.includes(k.key)} onChange={(e) => set({ weights: { ...d.weights, [k.key]: Number(e.target.value) } })} />
              <small className="vx-faint">por {k.unit}{d.weights[k.key] !== DENSITY_WEIGHTS[k.key] ? ` · padrão ${DENSITY_WEIGHTS[k.key]}` : ''}</small>
            </li>
          ))}
        </ul>
      </div>
      <div className="vx-dc-sec">
        <h4>Calibrar com uma contagem real</h4>
        <p className="vx-help">Conte as pessoas que passam em frente a uma unidade durante uma hora. O Vértice ajusta todas as estimativas na mesma proporção. Fator atual: <b>×{String(d.factor).replace('.', ',')}</b>{cfg.calibration?.at ? ` (calibrado em ${new Date(cfg.calibration.at).toLocaleDateString('pt-BR')} com ${cfg.calibration.unitName})` : ''}.</p>
        {!cells.length ? <p className="vx-help vx-warn-text">Meça a área da unidade no mapa antes de calibrar.</p> : (
          <>
            <div className="vx-dc-row">
              <Select label="Unidade" value={cal.unit} disabled={ro} options={[{ value: '', label: 'Escolha…' }, ...placed.map((u) => ({ value: u.id, label: u.name }))]} onChange={(e) => setCal((c) => ({ ...c, unit: e.target.value }))} />
              <Select label="Dia" value={cal.dow} disabled={ro} options={DIAS} onChange={(e) => setCal((c) => ({ ...c, dow: Number(e.target.value) }))} />
              <Select label="Hora da contagem" value={cal.hour} disabled={ro} options={Array.from({ length: 24 }, (_, h) => ({ value: h, label: `${hh(h)} às ${hh((h + 1) % 24)}` }))} onChange={(e) => setCal((c) => ({ ...c, hour: Number(e.target.value) }))} />
              <Input label="Pessoas contadas" type="number" min="1" value={cal.counted} disabled={ro} onChange={(e) => setCal((c) => ({ ...c, counted: e.target.value }))} />
            </div>
            {calUnit && !est && <p className="vx-help vx-warn-text">{calUnit.name} está fora da área medida.</p>}
            {est && (
              <div className="vx-dc-cal">
                <span>Estimativa hoje: <b>{fmt(est.pphNow)} pessoas/h</b></span>
                {novo != null && <span>Novo fator: <b>×{String(novo).replace('.', ',')}</b></span>}
                <Button size="sm" variant="primary" disabled={ro || novo == null} onClick={() => { set({ factor: novo, calibration: { unitId: calUnit.id, unitName: calUnit.name, counted: Number(cal.counted), estimated: est.pphNow, hour: cal.hour, dow: cal.dow, at: Date.now() } }); toast(`Fator ×${String(novo).replace('.', ',')} aplicado. Salve para valer para a equipe.`); }}>Aplicar</Button>
              </div>
            )}
          </>
        )}
        <Input label="Fator de calibração (manual)" type="number" min="0.1" max="10" step="0.05" value={d.factor} disabled={ro} onChange={(e) => set({ factor: Number(e.target.value) })} help="1 = sem ajuste. 2 = o dobro de pessoas em todo o mapa." />
      </div>
    </Modal>
  );
}

