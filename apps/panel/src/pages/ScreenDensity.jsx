// Densidade ligada a cada tela: as fixas pelo raio em volta da localização (da tela ou da unidade)
// e as de veículo pelo trajeto de cada dia. Mede sozinho os blocos necessários (com as mesmas
// reservas do mapa) e guarda o resumo de cada tela em companies/{c}/densidadeTelas/{id}.
import { useEffect, useMemo, useState } from 'react';
import {
  DENSITY_KINDS, densityGrid, tilesFor, unionBbox, screenPlace, screenSummary, vehicleDay, cellIndex, densityLevel, trackKm, peakHoursOf,
} from '@vertice/shared';
import { rebuildManifests } from '../data/manifests.js';
import { api } from '../data/api.js';
import { useCol } from '../data/hooks.js';
import { Button, Card, Table, Segmented, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { downloadCsv } from '../ui/download.js';
import { medirBlocos } from './densidadeFonte.js';
import { HourChart } from './DensityMetrics.jsx';

const fmt = (n) => Math.round(n || 0).toLocaleString('pt-BR');
const hh = (h) => `${String(h).padStart(2, '0')}h`;
const DIAS = [{ value: 1, label: 'Dia útil' }, { value: 6, label: 'Sábado' }, { value: 0, label: 'Domingo' }];
const DKEY = { 1: 'util', 6: 'sab', 0: 'dom' };
const SOURCE = { unidade: 'local da unidade', tela: 'local da tela', veiculo: 'posição do veículo' };
const MAX_BLOCOS = 40;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`);

/** Mede os blocos pedidos (cache, equipe, servidor, OpenStreetMap) e devolve a grade com a configuração. */
function useBlocos(cid, tiles, cfg) {
  const key = tiles.map((t) => t.join(',')).sort().join('|');
  const [st, setSt] = useState({ loading: false, points: null, prog: [0, 0], info: null });
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!tiles.length) { setSt({ loading: false, points: [], prog: [0, 0], info: null }); return undefined; }
    let alive = true;
    setSt((s) => ({ ...s, loading: true, prog: [0, tiles.length] }));
    medirBlocos(cid, tiles, (d, t) => alive && setSt((s) => ({ ...s, prog: [d, t] })))
      .then((r) => alive && setSt({ loading: false, points: r.points, prog: [tiles.length, tiles.length], info: r }));
    return () => { alive = false; };
  }, [cid, key, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const bbox = useMemo(() => unionBbox(tiles), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cells = useMemo(() => (st.points && bbox ? densityGrid(st.points, bbox, cfg.cellM, cfg) : []), [st.points, bbox, cfg]);
  return { ...st, cells, bbox, refresh: () => setRev((r) => r + 1) };
}

function Progresso({ st, what }) {
  if (st.loading) {
    return <p className="vx-help"><span className="vx-spinner" aria-hidden /> Medindo o movimento {what}… {st.prog[0]} de {st.prog[1]} {st.prog[1] === 1 ? 'bloco' : 'blocos'} de ~4 km.</p>;
  }
  if (!st.info) return null;
  const { falhas, antigas, oldest } = st.info;
  if (falhas) return <p className="vx-help vx-warn-text">{falhas} {falhas === 1 ? 'bloco não foi medido' : 'blocos não foram medidos'} agora (OpenStreetMap fora do ar e sem medição guardada). Os números dessas partes ficam de fora.</p>;
  if (antigas) return <p className="vx-help vx-warn-text">Parte da medição é antiga ou parcial (desde {new Date(oldest).toLocaleDateString('pt-BR')}): o OpenStreetMap não respondeu agora.</p>;
  return <p className="vx-help">Medição de {new Date(oldest).toLocaleDateString('pt-BR')} ou mais nova, guardada para a equipe.</p>;
}

/** Guarda o resumo da tela se mudou (evita gravar a cada abertura). */
function guardar(base, saved, id, data) {
  const old = saved?.find((x) => x.id === id);
  const same = old && JSON.stringify({ ...old, id: undefined, at: undefined }) === JSON.stringify({ ...JSON.parse(JSON.stringify(data)), id: undefined, at: undefined });
  const fresh = old?.at && Date.now() - (typeof old.at === 'number' ? old.at : old.at?.toMillis?.() || 0) < 6 * 3600_000;
  if (same && fresh) return;
  api.set(`${base}/densidadeTelas/${id}`, { ...data, at: api.NOW }).catch(() => {});
}

/* ---------- Horário de pico da tela (programação por densidade) ---------- */

/** Grava as 4 horas de mais movimento na tela: as mídias "mais vezes no pico" e o gatilho de pico usam. */
function PicoDaTela({ base, cid, screen, hourly }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!screen) return null;
  const sug = peakHoursOf(hourly, 4);
  const atual = screen.peakHours || [];
  const igual = atual.length === sug.length && atual.every((h, i) => h === sug[i]);
  const salvar = async (horas) => {
    setBusy(true);
    try {
      await api.update(`${base}/screens/${screen.id}`, { peakHours: horas, updatedAt: api.NOW });
      await rebuildManifests(cid, [screen.id]);
      toast(horas.length ? `Pico de ${screen.name}: ${horas.map(hh).join(', ')}. As mídias marcadas passam mais vezes nessas horas.` : 'Horário de pico tirado desta tela.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vx-sd-pico">
      <div>
        <b><Icon name="bolt" /> Programação pelo movimento</b>
        <small>{atual.length ? `Pico em uso: ${atual.map(hh).join(', ')}` : 'Sem horário de pico definido nesta tela.'}{!igual && sug.length ? ` · Sugerido: ${sug.map(hh).join(', ')}` : ''}</small>
      </div>
      {!igual && sug.length > 0 && <Button size="sm" variant="primary" icon="check" loading={busy} onClick={() => salvar(sug)}>Usar como horário de pico</Button>}
      {igual && atual.length > 0 && <Button size="sm" variant="ghost" loading={busy} onClick={() => salvar([])}>Tirar</Button>}
    </div>
  );
}

/* ---------- Telas fixas ---------- */

function TelasFixas({ base, cid, cfg, screens, units, hora, setHora, dia, setDia, onShowOnMap, initial }) {
  const saved = useCol(`${base}/densidadeTelas`);
  const fixas = useMemo(() => (screens || []).filter((s) => !s.tracking?.on), [screens]);
  const located = useMemo(() => fixas.map((s) => ({ s, place: screenPlace(s, units) })).filter((x) => x.place), [fixas, units]);
  const semLugar = fixas.length - located.length;
  const tiles = useMemo(() => tilesFor(located.map((x) => x.place), cfg.radiusM).slice(0, MAX_BLOCOS), [located, cfg.radiusM]);
  const st = useBlocos(cid, tiles, cfg);
  const [sel, setSel] = useState(initial || null);
  const d = dia === 0 || dia === 6 ? dia : 1;

  const rows = useMemo(() => located.map(({ s, place }) => {
    const r = st.cells.length ? screenSummary(st.cells, place, cfg) : null;
    const unit = units.find((u) => u.id === s.unitId);
    return { id: s.id, name: s.name, unit: unit?.name || '—', place, r };
  }), [located, st.cells, cfg, units]);
  const max = Math.max(1, ...rows.map((x) => x.r?.perDay[DKEY[d]] || 0));

  useEffect(() => {
    if (st.loading || !st.points) return;
    for (const x of rows) {
      if (!x.r) continue;
      guardar(base, saved, x.id, { kind: 'fixa', place: x.place, perDay: x.r.perDay, peakHour: x.r.peakHour, peakPph: x.r.peakPph, radiusM: cfg.radiusM });
    }
  }, [st.loading, st.points, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = rows.find((x) => x.id === sel) || [...rows].filter((x) => x.r).sort((a, b) => b.r.perDay[DKEY[d]] - a.r.perDay[DKEY[d]])[0] || null;
  const exportar = () => downloadCsv(`movimento-por-tela-${ymd(new Date())}.csv`, rows, [
    { label: 'Tela', value: 'name' }, { label: 'Unidade', value: 'unit' },
    { label: 'Latitude', value: (r) => r.place.lat.toFixed(5) }, { label: 'Longitude', value: (r) => r.place.lng.toFixed(5) },
    { label: `Pessoas/dia útil (raio ${cfg.radiusM} m)`, value: (r) => r.r?.perDay.util ?? '' }, { label: 'Pessoas/sábado', value: (r) => r.r?.perDay.sab ?? '' },
    { label: 'Pessoas/domingo', value: (r) => r.r?.perDay.dom ?? '' }, { label: 'Hora de pico', value: (r) => (r.r ? hh(r.r.peakHour) : '') },
    { label: 'Pessoas/h no pico', value: (r) => r.r?.peakPph ?? '' }, { label: 'Melhor janela', value: (r) => (r.r?.windows[0] ? `${hh(r.r.windows[0].from)}-${hh(r.r.windows[0].to % 24)}` : '') },
  ]);

  if (!fixas.length) return <p className="vx-help">Nenhuma tela fixa. As telas em veículos estão na aba Veículos.</p>;
  return (
    <>
      <div className="vx-sd-bar">
        <Progresso st={st} what="em volta das telas" />
        <div className="vx-dm-actions">
          <Segmented options={DIAS} value={d} onChange={setDia} />
          <Button size="sm" icon="download" onClick={exportar} disabled={!rows.length}>CSV</Button>
          <Button size="sm" icon="sync" onClick={st.refresh} disabled={st.loading}>Medir de novo</Button>
        </div>
      </div>
      {semLugar > 0 && <p className="vx-help"><Icon name="alert" /> {semLugar} {semLugar === 1 ? 'tela sem localização' : 'telas sem localização'}: marque a unidade delas no mapa.</p>}
      <Table
        defaultSort={{ key: 'dia', dir: 'desc' }}
        rowKey={(r) => r.id}
        onRowClick={(r) => setSel(r.id)}
        columns={[
          { key: 'name', label: 'Tela', sort: (r) => r.name, render: (r) => <span className={`vx-sd-name${cur?.id === r.id ? ' is-sel' : ''}`}><b>{r.name}</b><small>{r.unit} · {SOURCE[r.place.source]}</small></span> },
          { key: 'dia', label: `Pessoas/dia (${DIAS.find((x) => x.value === d).label.toLowerCase()})`, sort: (r) => r.r?.perDay[DKEY[d]] ?? -1, sortFirst: 'desc',
            render: (r) => (r.r ? <span className="vx-sd-val"><span className="vx-dm-kind-bar"><i style={{ width: `${(r.r.perDay[DKEY[d]] / max) * 100}%` }} /></span>{fmt(r.r.perDay[DKEY[d]])}</span> : <span className="vx-faint">{st.loading ? '…' : 'sem dados'}</span>) },
          { key: 'agora', label: `Às ${hh(hora)}`, align: 'right', sort: (r) => r.r?.hourly[DKEY[d]][hora] ?? -1, sortFirst: 'desc',
            render: (r) => { if (!r.r) return '—'; const v = r.r.hourly[DKEY[d]][hora]; const lv = densityLevel(v, cfg.levels); return <span className="vx-dm-lv"><i style={{ background: lv.color }} />{fmt(v)}/h</span>; } },
          { key: 'pico', label: 'Pico (dia útil)', align: 'right', sort: (r) => r.r?.peakPph ?? -1, sortFirst: 'desc', render: (r) => (r.r ? `${hh(r.r.peakHour)} · ${fmt(r.r.peakPph)}/h` : '—') },
          { key: 'janela', label: 'Melhor horário', render: (r) => (r.r?.windows[0] ? `${hh(r.r.windows[0].from)} às ${hh(r.r.windows[0].to % 24)}` : '—') },
        ]}
        rows={rows}
      />
      {cur?.r && (
        <div className="vx-dm-grid2 vx-sd-detail">
          <Card title={`${cur.name} — pessoas por hora no raio de ${cfg.radiusM} m`} icon="chart"
            actions={<Button size="sm" variant="ghost" icon="map" onClick={() => onShowOnMap(st.points, st.bbox, { lat: cur.place.lat, lng: cur.place.lng })}>Ver no mapa</Button>}>
            <HourChart hourly={cur.r.hourly[DKEY[d]]} hora={hora} from={cfg.from} to={cfg.to} onPick={setHora} unit="pessoas/h em volta da tela" foot="clique numa barra para escolher a hora" />
          </Card>
          <Card title="Resumo da tela" icon="screen">
            <div className="vx-sd-kpis">
              <div><span>Dia útil</span><b>{fmt(cur.r.perDay.util)}</b></div>
              <div><span>Sábado</span><b>{fmt(cur.r.perDay.sab)}</b></div>
              <div><span>Domingo</span><b>{fmt(cur.r.perDay.dom)}</b></div>
              <div><span>No horário de anúncio</span><b>{cur.r.perDay.util ? `${Math.round((cur.r.inWindow / cur.r.perDay.util) * 100)}%` : '—'}</b></div>
            </div>
            <h4 className="vx-dm-sub">Melhores horários (dia útil)</h4>
            <ol className="vx-dm-windows">
              {cur.r.windows.map((w, i) => (
                <li key={w.from}><span className="vx-dm-rank">{i + 1}</span><div><b>{hh(w.from)} às {hh(w.to % 24)}</b><small>≈ {fmt(w.people)} pessoas em volta</small></div></li>
              ))}
            </ol>
            <p className="vx-help">Pessoas que passam a até {cfg.radiusM} m da tela ({SOURCE[cur.place.source]}). O raio muda em Configurar.</p>
            <PicoDaTela base={base} cid={cid} screen={(screens || []).find((x) => x.id === cur.id)} hourly={cur.r.hourly.util} />
          </Card>
        </div>
      )}
    </>
  );
}

/* ---------- Telas em veículos ---------- */

function Veiculos({ base, cid, cfg, screens, live, hora, setHora, onShowOnMap, initial }) {
  const saved = useCol(`${base}/densidadeTelas`);
  const vehicles = useMemo(() => (screens || []).filter((s) => s.tracking?.on), [screens]);
  const [vid, setVid] = useState(initial || null);
  const v = vehicles.find((x) => x.id === vid) || vehicles[0] || null;
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return ymd(d); }), []);
  const [day, setDay] = useState(days[0]);
  const [tracks, setTracks] = useState(null); // date → points
  const livePts = v ? live[v.id]?.points : null;

  useEffect(() => {
    if (!v) return undefined;
    let alive = true;
    setTracks(null);
    Promise.all(days.map((d) => api.getDoc(`${base}/tracks/${v.id}_${d}`).then((t) => [d, t?.points || []], () => [d, []])))
      .then((list) => alive && setTracks(Object.fromEntries(list)));
    return () => { alive = false; };
  }, [v?.id, base]); // eslint-disable-line react-hooks/exhaustive-deps
  // Hoje vem ao vivo.
  const all = useMemo(() => (tracks ? { ...tracks, [days[0]]: livePts?.length ? livePts : tracks[days[0]] } : null), [tracks, livePts, days]);

  // Blocos do trajeto: o dia escolhido primeiro (se passar do limite, os outros dias ficam parciais).
  const tiles = useMemo(() => {
    if (!all) return [];
    const order = [day, ...days.filter((d) => d !== day)];
    const out = new Map();
    for (const d of order) {
      const pts = (all[d] || []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 400)) === 0).map((p) => ({ lat: p.a, lng: p.o }));
      for (const t of tilesFor(pts, 150)) { if (out.size >= MAX_BLOCOS) break; out.set(t.join(','), t); }
    }
    return [...out.values()];
  }, [all, day, days]);
  const st = useBlocos(cid, tiles, cfg);
  const find = useMemo(() => cellIndex(st.cells), [st.cells]);
  const perDay = useMemo(() => (all && st.cells.length ? days.map((d) => ({ date: d, pts: all[d] || [], m: (all[d] || []).length > 1 ? vehicleDay(all[d], st.cells, cfg, find) : null })) : []), [all, st.cells, cfg, find, days]);
  const cur = perDay.find((x) => x.date === day);

  useEffect(() => {
    if (!v || st.loading || !perDay.length) return;
    const used = perDay.filter((x) => x.m);
    const avg = (f) => (used.length ? Math.round(used.reduce((a, x) => a + f(x.m), 0) / used.length) : 0);
    guardar(base, saved, v.id, {
      kind: 'veiculo', perDay: {}, radiusM: cfg.radiusM,
      days: used.map((x) => ({ date: x.date, km: x.m.km, people: x.m.people, minutes: x.m.minutes, peakHour: x.m.peakHour })),
      avgPeople: avg((m) => m.people), avgKm: Math.round((used.reduce((a, x) => a + x.m.km, 0) / Math.max(1, used.length)) * 10) / 10,
    });
  }, [st.loading, perDay]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!vehicles.length) return <p className="vx-help">Nenhuma tela em veículo. Ligue a localização em tempo real da tela (Telas › editar › Tela em veículo).</p>;
  const label = (d) => (d === days[0] ? 'Hoje' : d === days[1] ? 'Ontem' : `${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const exportar = () => downloadCsv(`movimento-${(v.vehicle?.plate || v.name).replace(/\W+/g, '-')}-${days[0]}.csv`, perDay, [
    { label: 'Data', value: (r) => r.date }, { label: 'Km', value: (r) => r.m?.km ?? 0 }, { label: 'Minutos rodando', value: (r) => r.m?.minutes ?? 0 },
    { label: 'Pessoas cruzadas', value: (r) => r.m?.people ?? 0 }, { label: 'Pessoas por km', value: (r) => r.m?.perKm ?? '' },
    { label: 'Hora com mais pessoas', value: (r) => (r.m ? hh(r.m.peakHour) : '') }, { label: '% do tempo em movimento alto', value: (r) => (r.m ? Math.round(r.m.highShare * 100) : '') },
  ]);
  const maxP = Math.max(1, ...perDay.map((x) => x.m?.people || 0));
  return (
    <>
      <div className="vx-sd-bar">
        <div className="vx-sd-pick">
          {vehicles.length > 1 && (
            <select className="vx-input vx-select" value={v.id} onChange={(e) => setVid(e.target.value)} aria-label="Veículo">
              {vehicles.map((x) => <option key={x.id} value={x.id}>{x.vehicle?.plate ? `${x.vehicle.plate} · ${x.name}` : x.name}</option>)}
            </select>
          )}
          {vehicles.length === 1 && <b>{v.vehicle?.plate ? `${v.vehicle.plate} · ` : ''}{v.name}</b>}
          {v.vehicle?.driver && <span className="vx-faint">{v.vehicle.driver}{v.vehicle.service ? ` (${v.vehicle.service})` : ''}</span>}
        </div>
        <div className="vx-dm-actions">
          <Button size="sm" icon="download" onClick={exportar} disabled={!perDay.length}>CSV</Button>
          <Button size="sm" icon="sync" onClick={st.refresh} disabled={st.loading}>Medir de novo</Button>
        </div>
      </div>
      {!all ? <p className="vx-help"><span className="vx-spinner" aria-hidden /> Carregando os trajetos dos últimos 7 dias…</p> : <Progresso st={st} what="no trajeto" />}
      {perDay.length > 0 && (
        <Table
          rowKey={(r) => r.date}
          onRowClick={(r) => setDay(r.date)}
          columns={[
            { key: 'date', label: 'Dia', render: (r) => <span className={`vx-sd-name${r.date === day ? ' is-sel' : ''}`}><b>{label(r.date)}</b><small>{['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(`${r.date}T12:00`).getDay()]}</small></span> },
            { key: 'people', label: 'Pessoas cruzadas', render: (r) => (r.m ? <span className="vx-sd-val"><span className="vx-dm-kind-bar"><i style={{ width: `${(r.m.people / maxP) * 100}%` }} /></span>≈ {fmt(r.m.people)}</span> : <span className="vx-faint">sem trajeto</span>) },
            { key: 'km', label: 'Km', align: 'right', render: (r) => (r.m ? String(r.m.km).replace('.', ',') : (r.pts.length ? String(trackKm(r.pts)).replace('.', ',') : '—')) },
            { key: 'tempo', label: 'Rodando', align: 'right', render: (r) => (r.m ? dur(r.m.minutes) : '—') },
            { key: 'pkm', label: 'Pessoas/km', align: 'right', render: (r) => (r.m?.perKm != null ? fmt(r.m.perKm) : '—') },
            { key: 'alto', label: 'Em movimento alto', align: 'right', render: (r) => (r.m ? `${Math.round(r.m.highShare * 100)}%` : '—') },
          ]}
          rows={perDay}
        />
      )}
      {cur?.m && (
        <div className="vx-dm-grid2 vx-sd-detail">
          <Card title={`${label(day)} — pessoas cruzadas por hora`} icon="chart"
            actions={<Button size="sm" variant="ghost" icon="map" onClick={() => onShowOnMap(st.points, st.bbox, null, cur.pts)}>Ver trajeto no mapa</Button>}>
            <HourChart hourly={cur.m.hourly} hora={hora} from={cfg.from} to={cfg.to} onPick={setHora} unit="pessoas cruzadas" foot="pessoas do lugar × tempo que o veículo ficou ali" />
            {cur.m.covered < 0.95 && <p className="vx-help vx-warn-text">{Math.round((1 - cur.m.covered) * 100)}% do tempo foi em lugares sem medição (fora dos blocos medidos).</p>}
          </Card>
          <Card title="Onde mais rendeu" icon="pin">
            <div className="vx-sd-kpis">
              <div><span>Pessoas cruzadas</span><b>≈ {fmt(cur.m.people)}</b></div>
              <div><span>Km rodados</span><b>{String(cur.m.km).replace('.', ',')}</b></div>
              <div><span>Melhor hora</span><b>{hh(cur.m.peakHour)}</b></div>
              <div><span>Tempo em movimento alto</span><b>{Math.round(cur.m.highShare * 100)}%</b></div>
            </div>
            <Table
              rowKey={(r) => `${r.lat},${r.lng}`}
              onRowClick={(r) => onShowOnMap(st.points, st.bbox, r, cur.pts)}
              columns={[
                { key: 'i', label: '#', width: 30, render: (r) => cur.m.spots.indexOf(r) + 1 },
                { key: 'main', label: 'Lugar', render: (r) => DENSITY_KINDS.find((k) => k.key === r.main)?.label || '—' },
                { key: 'hour', label: 'Passou às', align: 'right', render: (r) => hh(r.hour) },
                { key: 'people', label: 'Pessoas', align: 'right', render: (r) => `≈ ${fmt(r.people)}` },
                { key: 'min', label: 'Tempo ali', align: 'right', render: (r) => dur(r.minutes) },
              ]}
              rows={cur.m.spots}
            />
            <p className="vx-help">Clique num lugar para vê-lo no mapa.</p>
          </Card>
        </div>
      )}
    </>
  );
}

/* ---------- Abas ---------- */

export function DensityHub({ base, cfg, screens, units, live, hora, setHora, dia, setDia, onShowOnMap, area, initialScreen }) {
  const cid = base.split('/')[1];
  const temVeiculo = (screens || []).some((s) => s.tracking?.on);
  const temFixa = (screens || []).some((s) => !s.tracking?.on);
  const inicial = (screens || []).find((s) => s.id === initialScreen);
  const [aba, setAba] = useState(inicial ? (inicial.tracking?.on ? 'veiculos' : 'telas') : temFixa ? 'telas' : temVeiculo ? 'veiculos' : 'area');
  const tabs = [
    { value: 'telas', label: 'Por tela', icon: 'screen' },
    ...(temVeiculo ? [{ value: 'veiculos', label: 'Por veículo', icon: 'map' }] : []),
    { value: 'area', label: 'Área do mapa', icon: 'layers' },
  ];
  return (
    <section className="vx-dm" aria-label="Movimento de pessoas">
      <div className="vx-dm-head">
        <div>
          <h2>Movimento de pessoas</h2>
          <p className="vx-help">Estimativa ligada a cada tela pela localização dela: as fixas pelo raio em volta, as de veículo pelo trajeto de cada dia{cfg.factor !== 1 ? ` (calibração ×${String(cfg.factor).replace('.', ',')})` : ''}.</p>
        </div>
        <Segmented options={tabs} value={aba} onChange={setAba} />
      </div>
      {aba === 'telas' && <Card><TelasFixas base={base} cid={cid} cfg={cfg} screens={screens} units={units} hora={hora} setHora={setHora} dia={dia} setDia={setDia} onShowOnMap={onShowOnMap} initial={initialScreen} /></Card>}
      {aba === 'veiculos' && <Card><Veiculos base={base} cid={cid} cfg={cfg} screens={screens} live={live} hora={hora} setHora={setHora} onShowOnMap={onShowOnMap} initial={initialScreen} /></Card>}
      {aba === 'area' && (area || <Card><p className="vx-help">Meça a área do mapa (card Densidade de pessoas, ao lado do mapa) para ver as métricas de qualquer região, com ou sem telas.</p></Card>)}
    </section>
  );
}
