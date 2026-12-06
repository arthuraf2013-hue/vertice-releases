import { useEffect, useMemo, useRef, useState } from 'react';
import {
  screenStatus, STATUS_LABEL, positionState, trackKm, vehicleLabel, VEHICLE_COLORS, normalizeVehicle,
  densityGrid, peopleAt, densityLevel, trackExposure,
} from '@vertice/shared';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { useCol, useNow, useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';
import { PageHeader, Button, Card, Loading, EmptyState, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { searchAddress } from './CompanyExtra.jsx';
import { medirDensidade, densidadeGuardada } from './densidadeFonte.js';
import { DensityMetrics, DensityConfigModal, useDensityConfig } from './DensityMetrics.jsx';
import { DensityHub } from './ScreenDensity.jsx';

// Leaflet e o mapa do OpenStreetMap vêm da internet só quando a página abre.
const LEAFLET_JS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_CSS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIB = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const COLOR = { online: '#11724f', warn: '#b4470c', offline: '#9b1c1c', sync: '#2d64a8', idle: '#5f6e84' };
const RANK = { offline: 4, warn: 3, sync: 2, idle: 1, online: 0 };

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletP = leafletP || new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = LEAFLET_CSS;
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = LEAFLET_JS;
    s.onload = () => resolve(window.L);
    s.onerror = () => { leafletP = null; reject(new Error('Sem internet para carregar o mapa.')); };
    document.head.appendChild(s);
  });
  return leafletP;
}

/** Situação da unidade: a pior entre as telas dela. */
function unitState(screens, now) {
  const st = screens.map((s) => screenStatus(s, now).key);
  const worst = st.sort((a, b) => RANK[b] - RANK[a])[0] || 'idle';
  const count = (k) => st.filter((x) => x === k).length;
  return { worst, online: count('online'), warn: count('warn') + count('sync'), offline: count('offline'), total: st.length };
}

/** Carro visto de cima, apontando para a direção do movimento (0° = norte). */
function carSvg(body, heading, kind) {
  const h = kind === 'onibus' || kind === 'caminhao' ? 46 : kind === 'moto' ? 26 : 36;
  const w = kind === 'moto' ? 10 : 18;
  const x = (24 - w) / 2;
  return `<svg viewBox="0 0 24 48" width="20" height="40" style="transform:rotate(${heading}deg)"><rect x="${x}" y="${(48 - h) / 2}" width="${w}" height="${h}" rx="${kind === 'moto' ? 5 : 6}" fill="${body}" stroke="#0b1534" stroke-width="1.6"/>`
    + (kind === 'moto' ? '' : `<rect x="${x + 2.5}" y="${(48 - h) / 2 + 7}" width="${w - 5}" height="7" rx="2" fill="#0b1534" opacity=".8"/><rect x="${x + 2.5}" y="${(48 + h) / 2 - 11}" width="${w - 5}" height="5" rx="2" fill="#0b1534" opacity=".6"/>`)
    + `<circle cx="${x + 3}" cy="${(48 - h) / 2 + 2}" r="1.5" fill="#fde047"/><circle cx="${x + w - 3}" cy="${(48 - h) / 2 + 2}" r="1.5" fill="#fde047"/></svg>`;
}

/** Hora com mais gente somando a área inteira. */
function picoHora(cells, dia) {
  let best = 0; let bestH = 12;
  for (let h = 0; h < 24; h++) {
    const t = cells.reduce((a, c) => a + peopleAt(c, h, dia), 0);
    if (t > best) { best = t; bestH = h; }
  }
  return bestH;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Mapa de telas: cada unidade é um ponto com a cor da pior situação das telas dela.
 * Unidade sem local: escolha e clique no mapa (ou busque o endereço) para marcar.
 */
export function ScreenMap() {
  const { base, units, can, user, profile } = useSession();
  const toast = useToast();
  const now = useNow();
  const screens = useCol(`${base}/screens`);
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const [err, setErr] = useState('');
  const [placing, setPlacing] = useState(null);
  const [ready, setReady] = useState(false);
  const placingRef = useRef(null);
  placingRef.current = placing;
  // Telas em veículo: posição ao vivo e trajeto do dia (cada uma ouvida por um <VehicleFeed>).
  const [params] = useSearchParams();
  const tracked = useMemo(() => (screens || []).filter((s) => s.tracking?.on), [screens]);
  const [live, setLive] = useState({}); // id → { pos, points }
  const [sel, setSel] = useState(() => params.get('tela'));
  const vLayer = useRef(null);
  const onFeed = useMemo(() => (id, data) => setLive((m) => ({ ...m, [id]: { ...m[id], ...data } })), []);
  // Densidade de pessoas (estimativa por local e horário) na área do mapa.
  const dLayer = useRef(null);
  const [dens, setDens] = useState({ on: false, loading: false, err: '', bbox: null, points: [] });
  const [hora, setHora] = useState(() => new Date().getHours());
  const [dia, setDia] = useState(() => new Date().getDay());
  const [foco, setFoco] = useState(null); // quadrado ou unidade escolhida nas métricas
  const [rotaDia, setRotaDia] = useState(null); // trajeto de um dia escolhido em Por veículo
  const dc = useDensityConfig(base);
  const cfg = dc.cfg;
  const [cfgOpen, setCfgOpen] = useState(false);
  const cells = useMemo(() => (dens.bbox ? densityGrid(dens.points, dens.bbox, cfg.cellM, cfg) : []), [dens.points, dens.bbox, cfg]);

  const byUnit = useMemo(() => {
    const m = new Map();
    for (const s of screens || []) m.set(s.unitId || '', [...(m.get(s.unitId || '') || []), s]);
    return m;
  }, [screens]);
  const placed = units.filter((u) => u.geo?.lat != null);
  const missing = units.filter((u) => u.geo?.lat == null);

  // Cria o mapa quando a caixa dele existe. Na 2ª visita o Leaflet já está carregado e responde na
  // hora — antes das telas chegarem, quando a página ainda mostra "Carregando" e a caixa não existe.
  // Por isso espera as telas (antes, o mapa ficava em branco ao voltar para esta página).
  const temCaixa = !!screens && !err;
  useEffect(() => {
    if (!temCaixa) return undefined;
    let alive = true;
    loadLeaflet().then((L) => {
      if (!alive || !box.current || map.current) return;
      map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([-8.05, -34.9], 12);
      L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIB }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      dLayer.current = L.layerGroup().addTo(map.current);
      vLayer.current = L.layerGroup().addTo(map.current);
      map.current.on('click', async (e) => {
        const u = placingRef.current;
        if (!u) return;
        await api.update(`${base}/units/${u.id}`, { geo: { ...(u.geo || {}), lat: e.latlng.lat, lon: e.latlng.lng } });
        setPlacing(null);
        toast(`${u.name} marcada no mapa.`);
      });
      setErr('');
      setReady(true);
    }, (e) => alive && setErr(e.message));
    return () => { alive = false; map.current?.remove(); map.current = null; setReady(false); };
  }, [temCaixa]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pontos (atualiza com a situação das telas).
  useEffect(() => {
    const L = window.L;
    if (!L || !map.current || !layer.current) return;
    layer.current.clearLayers();
    const pts = [];
    for (const u of placed) {
      const list = byUnit.get(u.id) || [];
      const st = unitState(list, now);
      const icon = L.divIcon({
        className: 'vx-map-pin',
        html: `<span style="--c:${COLOR[st.worst]}"><b>${st.total}</b></span>`,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });
      const mk = L.marker([u.geo.lat, u.geo.lon], { icon, draggable: can('admin'), title: u.name, keyboard: true }).addTo(layer.current);
      mk.bindPopup(`<div class="vx-map-pop"><b>${esc(u.name)}</b><span>${esc(u.address || '')}</span><ul>${list.map((s) => {
        const k = screenStatus(s, now).key;
        return `<li><i style="background:${COLOR[k]}"></i>${esc(s.name)} <small>${STATUS_LABEL[k]}</small></li>`;
      }).join('') || '<li>Sem telas</li>'}</ul><a href="#/telas">Ver telas</a></div>`);
      mk.on('dragend', async () => {
        const p = mk.getLatLng();
        await api.update(`${base}/units/${u.id}`, { geo: { ...(u.geo || {}), lat: p.lat, lon: p.lng } });
        toast(`Local de ${u.name} ajustado.`);
      });
      pts.push([u.geo.lat, u.geo.lon]);
    }
    if (pts.length && !map.current._vxFitted) {
      map.current.fitBounds(pts, { padding: [60, 60], maxZoom: 15 });
      map.current._vxFitted = true;
    }
  }, [placed, byUnit, now, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Veículos: seta na direção do movimento, cor pela situação; trajeto do dia do selecionado.
  const focused = useRef(null);
  useEffect(() => {
    const L = window.L;
    if (!L || !map.current || !vLayer.current) return;
    vLayer.current.clearLayers();
    for (const sc of tracked) {
      const d = live[sc.id] || {};
      const pos = d.pos;
      if (sel === sc.id && d.points?.length > 1) {
        L.polyline(d.points.map((p) => [p.a, p.o]), { color: '#2d64a8', weight: 4, opacity: 0.75 }).addTo(vLayer.current);
        L.circleMarker([d.points[0].a, d.points[0].o], { radius: 5, color: '#2d64a8', fillColor: '#fff', fillOpacity: 1, weight: 2 }).bindTooltip('Início do dia').addTo(vLayer.current);
      }
      if (pos?.lat == null) continue;
      const st = positionState(pos, now, sc.tracking?.sec);
      const c = { moving: '#11724f', stopped: '#2d64a8', stale: '#b4470c', error: '#9b1c1c', none: '#5f6e84' }[st.key];
      const v = sc.vehicle ? normalizeVehicle(sc.vehicle) : null;
      const icon = L.divIcon({
        className: 'vx-map-car',
        html: `<span class="${sel === sc.id ? 'is-sel' : ''}" style="--c:${c}">${carSvg(VEHICLE_COLORS[v?.color] || '#f4f4f5', Number(pos.heading) || 0, v?.kind)}</span><b>${esc(v?.plate || sc.name)}</b>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      const mk = L.marker([pos.lat, pos.lng], { icon, title: sc.name, zIndexOffset: 1000 }).addTo(vLayer.current);
      const expo = sel === sc.id && d.points?.length > 1 && cells.length ? trackExposure(d.points, cells) : 0;
      mk.bindPopup(`<div class="vx-map-pop"><b>${esc(sc.name)}</b>${v ? `<span>${esc(vehicleLabel(v))}</span>` : ''}${v?.phone ? `<span>Tel.: ${esc(v.phone)}</span>` : ''}<span>${esc(st.label)}</span>${expo ? `<span>≈ ${expo.toLocaleString('pt-BR')} pessoas no caminho hoje (estimativa)</span>` : ''}<span>Atualizada ${esc(st.at ? new Date(st.at).toLocaleTimeString('pt-BR') : '—')}${pos.acc ? ` · precisão ${pos.acc} m` : ''}</span>${d.points?.length ? `<span>Hoje: ${trackKm(d.points)} km</span>` : ''}<a href="#/telas?tela=${sc.id}">Abrir a tela</a></div>`);
      mk.on('click', () => setSel(sc.id));
      if (sel === sc.id && focused.current !== sc.id) {
        focused.current = sc.id;
        // Mostra o trajeto do dia inteiro; sem trajeto, aproxima no veículo.
        if (d.points?.length > 1) map.current.fitBounds([...d.points.map((p) => [p.a, p.o]), [pos.lat, pos.lng]], { padding: [50, 50], maxZoom: 16 });
        else map.current.setView([pos.lat, pos.lng], Math.max(map.current.getZoom(), 15));
      }
    }
  }, [tracked, live, sel, now, ready, cells]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quadrados da densidade, com a cor pela faixa de pessoas por hora naquela hora e dia.
  useEffect(() => {
    const L = window.L;
    if (!L || !dLayer.current) return;
    dLayer.current.clearLayers();
    if (!dens.on) return;
    for (const c of cells) {
      const pph = peopleAt(c, hora, dia);
      const lv = densityLevel(pph, cfg.levels);
      const r = L.rectangle([[c.s, c.w], [c.n, c.e]], { stroke: false, fillColor: lv.color, fillOpacity: lv.key === 'baixa' ? cfg.opacity * 0.47 : cfg.opacity, interactive: true });
      const k = c.counts || {};
      r.bindTooltip(`<b>≈ ${pph.toLocaleString('pt-BR')} pessoas/h</b> · ${lv.label}<br>${[k.shop && `${k.shop} lojas`, k.food && `${k.food} lugares de comida`, k.bus && `${k.bus} pontos de ônibus`, k.station && `${k.station} estações`, k.school && `${k.school} escolas`, k.office && `${k.office} escritórios`, k.health && `${k.health} saúde`, k.bank && `${k.bank} bancos`].filter(Boolean).join(', ')}`, { sticky: true });
      r.addTo(dLayer.current);
    }
    // Raio usado nas métricas, em volta de cada unidade.
    for (const u of units) {
      if (u.geo?.lat == null) continue;
      L.circle([u.geo.lat, u.geo.lon], { radius: cfg.radiusM, color: '#0b1b3f', weight: 1, dashArray: '4 4', fill: false, interactive: false }).addTo(dLayer.current);
    }
    if (rotaDia?.length > 1) L.polyline(rotaDia.map((p) => [p.a, p.o]), { color: '#e6a817', weight: 4, opacity: 0.9, interactive: false }).addTo(dLayer.current);
    if (foco) L.rectangle([[foco.s, foco.w], [foco.n, foco.e]], { color: '#e6a817', weight: 3, fill: false, interactive: false }).addTo(dLayer.current);
  }, [cells, hora, dia, dens.on, ready, cfg, units, foco, rotaDia]);

  // Mede a área visível (até ~8 km de lado) no OpenStreetMap.
  const medir = async (fixa = null) => {
    const m = map.current;
    if (!m) return;
    const b = m.getBounds();
    let bbox = Array.isArray(fixa) ? fixa : [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
    const ladoKm = Math.max((bbox[2] - bbox[0]) * 111, (bbox[3] - bbox[1]) * 111 * Math.cos((bbox[0] * Math.PI) / 180));
    // Área grande demais: mede 8 km em volta do centro do mapa (consulta mais leve).
    if (ladoKm > 8) {
      const c = m.getCenter();
      const dLat = 4 / 111;
      const dLng = 4 / (111 * Math.cos((c.lat * Math.PI) / 180));
      bbox = [Math.max(bbox[0], c.lat - dLat), Math.max(bbox[1], c.lng - dLng), Math.min(bbox[2], c.lat + dLat), Math.min(bbox[3], c.lng + dLng)];
    }
    setRotaDia(null);
    // Já mostra o que estiver guardado da área enquanto mede de novo.
    const antes = densidadeGuardada(bbox);
    setDens((d) => (antes ? { on: true, loading: true, err: '', bbox, points: antes.points, fonte: { ...antes, medindo: true } } : { ...d, on: true, loading: true, err: '' }));
    try {
      const r = await medirDensidade(base.split('/')[1], bbox);
      setDens({ on: true, loading: false, err: r.points.length ? '' : 'Nada mapeado nesta área.', bbox, points: r.points, fonte: r });
    } catch (e) {
      setDens((d) => ({ ...d, loading: false, err: e.message }));
    }
  };

  useEffect(() => { box.current?.classList.toggle('is-placing', !!placing); }, [placing]);

  const findAndPlace = async (u) => {
    try {
      const r = await searchAddress([u.address, u.city].filter(Boolean).join(', ') || u.name);
      if (!r.length) return toast('Endereço não encontrado. Clique no mapa para marcar.');
      await api.update(`${base}/units/${u.id}`, { geo: { lat: r[0].lat, lon: r[0].lon, city: r[0].city } });
      map.current?.setView([r[0].lat, r[0].lon], 16);
      toast(`${u.name} marcada pelo endereço. Arraste o ponto para ajustar.`);
    } catch (e) { toast(e.message); }
  };

  if (!screens) return <Loading />;
  const noUnit = byUnit.get('') || [];
  return (
    <div className="vx-page">
      <PageHeader overline="OPERAÇÃO" title="Mapa de telas" subtitle={tracked.length ? 'Unidades com a cor da pior situação das telas e, ao vivo, as telas em veículos.' : 'Cada ponto é uma unidade, com a cor da pior situação entre as telas dela.'} />
      <div className="vx-map-layout">
        <Card pad={false} className="vx-map-card">
          {err ? <EmptyState icon="map" title="Mapa indisponível">{err}</EmptyState> : <div ref={box} className="vx-map" role="application" aria-label="Mapa das unidades" />}
          {placing && <div className="vx-map-hint"><Icon name="pin" />Clique no mapa onde fica <b>{placing.name}</b>. <button type="button" onClick={() => setPlacing(null)}>Cancelar</button></div>}
        </Card>
        <div className="vx-map-side">
          {tracked.length > 0 && (
            <Card title="Veículos ao vivo" icon="pin">
              {tracked.map((sc) => <VehicleFeed key={sc.id} screen={sc} onData={onFeed} />)}
              <ul className="vx-map-cars">
                {tracked.map((sc) => {
                  const d = live[sc.id] || {};
                  const st = positionState(d.pos, now, sc.tracking?.sec);
                  return (
                    <li key={sc.id}>
                      <button type="button" className={sel === sc.id ? 'is-on' : ''} onClick={() => { setSel(sc.id); focused.current = null; }}>
                        <i className={`is-${st.key}`} />
                        <span><b>{sc.vehicle?.plate || sc.name}</b>{sc.vehicle && <small>{vehicleLabel({ ...sc.vehicle, plate: '' })}</small>}<small>{st.label}{st.at ? ` · ${Math.max(0, Math.round((now - st.at) / 1000))} s` : ''}</small></span>
                        <span className="vx-map-cars-km">
                          {d.points?.length > 1 && <small className="vx-faint">{trackKm(d.points)} km hoje</small>}
                          {dens.on && cells.length > 0 && d.points?.length > 1 && <small className="vx-faint">≈ {trackExposure(d.points, cells).toLocaleString('pt-BR')} pessoas</small>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="vx-help">Clique num veículo para ver o trajeto de hoje. A posição chega sozinha, sem recarregar.</p>
            </Card>
          )}
          <Card title="Densidade de pessoas" icon="users">
            <p className="vx-help">Estimativa de quanta gente passa em cada quadrado de {cfg.cellM} m, pelo que existe no lugar (comércio, comida, pontos de ônibus, estações, escolas, escritórios) e pela hora do dia.</p>
            <div className="vx-dens-ctrl">
              <Button size="sm" variant={dens.on && cells.length ? 'secondary' : 'primary'} icon="search" loading={dens.loading} onClick={() => medir()}>{cells.length ? 'Medir de novo nesta área' : 'Medir a área do mapa'}</Button>
              {dens.on && cells.length > 0 && <Button size="sm" variant="ghost" onClick={() => setDens((d) => ({ ...d, on: false }))}>Esconder</Button>}
              <Button size="sm" variant="ghost" icon="sliders" onClick={() => setCfgOpen(true)}>Configurar</Button>
            </div>
            {dens.err && <p className="vx-help vx-warn-text">{dens.err}</p>}
            {dens.on && !dens.err && dens.fonte && (
              <p className={`vx-help vx-dens-fonte${dens.fonte.antiga || dens.fonte.parcial ? ' vx-warn-text' : ''}`}>
                {dens.fonte.medindo
                  ? `Mostrando a medição de ${new Date(dens.fonte.at).toLocaleDateString('pt-BR')} enquanto atualiza…`
                  : dens.fonte.antiga
                  ? `O OpenStreetMap está fora do ar agora. Mostrando a medição de ${new Date(dens.fonte.at).toLocaleDateString('pt-BR')}.`
                  : dens.fonte.parcial
                    ? `Medição parcial: ${4 - dens.fonte.parcial} de 4 partes da área responderam. Meça de novo mais tarde para completar.`
                    : `Medido em ${new Date(dens.fonte.at).toLocaleDateString('pt-BR')} · ${dens.fonte.origem}.`}
              </p>
            )}
            {dens.on && cells.length > 0 && (
              <>
                <label className="vx-dens-hora"><span>Horário: <b>{String(hora).padStart(2, '0')}h</b></span>
                  <input type="range" min="0" max="23" value={hora} onChange={(e) => setHora(Number(e.target.value))} aria-label="Horário" />
                </label>
                <div className="vx-filter-chips">
                  {[[new Date().getDay(), 'Hoje'], [3, 'Dia útil'], [6, 'Sábado'], [0, 'Domingo']].map(([v, l]) => (
                    <button key={l} type="button" className={dia === v && (l !== 'Hoje' || dia === new Date().getDay()) ? 'is-on' : ''} onClick={() => setDia(v)}>{l}</button>
                  ))}
                  <button type="button" onClick={() => { setHora(new Date().getHours()); setDia(new Date().getDay()); }}>Agora</button>
                </div>
                <ul className="vx-map-legend vx-dens-legend">
                  {['baixa', 'media', 'alta', 'muito-alta'].map((k) => { const v = { baixa: 0, media: cfg.levels.media, alta: cfg.levels.alta, 'muito-alta': cfg.levels.muitoAlta }[k]; const lv = densityLevel(v, cfg.levels); return <li key={k}><i style={{ background: lv.color }} />{lv.label}<small className="vx-faint">{k === 'baixa' ? ` < ${cfg.levels.media}` : ` ${v}+`}/h</small></li>; })}
                </ul>
                <p className="vx-help">Pico da área às {String(picoHora(cells, dia)).padStart(2, '0')}h. É estimativa (OpenStreetMap e curva do horário), não contagem.</p>
              </>
            )}
          </Card>
          <Card title="Legenda" icon="pulse" iconTone="neutral">
            <ul className="vx-map-legend">
              {['online', 'warn', 'offline', 'idle'].map((k) => <li key={k}><i style={{ background: COLOR[k] }} />{STATUS_LABEL[k]}</li>)}
            </ul>
            <p className="vx-help">O número no ponto é a quantidade de telas da unidade.</p>
          </Card>
          {units.length === 0 ? (
            <Card><EmptyState icon="pin" title="Nenhuma unidade">Cadastre as lojas em Telas › Unidades para vê-las no mapa.</EmptyState></Card>
          ) : missing.length > 0 && (
            <Card title="Sem local no mapa" icon="pin">
              <ul className="vx-map-missing">
                {missing.map((u) => (
                  <li key={u.id}>
                    <div><b>{u.name}</b><span className="vx-faint">{(byUnit.get(u.id) || []).length} telas</span></div>
                    {can('admin') && <div className="vx-row-actions">
                      {(u.address || u.city) && <Button size="sm" icon="search" onClick={() => findAndPlace(u)}>Pelo endereço</Button>}
                      <Button size="sm" icon="pin" onClick={() => setPlacing(u)}>Clicar no mapa</Button>
                    </div>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {noUnit.length > 0 && <p className="vx-help"><Icon name="alert" />{noUnit.length} {noUnit.length === 1 ? 'tela está' : 'telas estão'} sem unidade e não aparecem no mapa.</p>}
          <p className="vx-help">Mapa © colaboradores do OpenStreetMap.</p>
        </div>
      </div>
      <DensityHub
        initialScreen={params.get('tela')}
        base={base} cfg={cfg} screens={screens} units={units} live={live} hora={hora} setHora={setHora} dia={dia} setDia={setDia}
        onShowOnMap={(points, bbox, focus, route) => {
          setDens({ on: true, loading: false, err: '', bbox, points, fonte: { origem: 'medição das telas', at: Date.now() } });
          setFoco(focus?.s != null ? focus : null);
          setRotaDia(route?.length > 1 ? route : null);
          const m = map.current;
          box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (!m) return;
          if (focus?.s != null) m.flyToBounds([[focus.s, focus.w], [focus.n, focus.e]], { maxZoom: 16, duration: 0.6 });
          else if (focus) m.flyTo([focus.lat, focus.lng], 16, { duration: 0.6 });
          else if (route?.length > 1) m.flyToBounds(route.map((p) => [p.a, p.o]), { padding: [30, 30], duration: 0.6 });
          else m.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]]);
        }}
        area={dens.on && cells.length > 0 ? (
        <DensityMetrics
          cells={cells} cfg={cfg} bbox={dens.bbox} dia={dia} setDia={setDia} hora={hora} setHora={setHora}
          fonte={dens.fonte} base={base} canEdit={can('editor')}
          userName={profile?.name || user?.email || ''}
          onFocus={(r) => {
            const m = map.current;
            if (!m) return;
            box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (r.s != null) { setFoco(r); m.flyToBounds([[r.s, r.w], [r.n, r.e]], { maxZoom: 16, duration: 0.6 }); } else { setFoco(null); m.flyTo([r.lat, r.lng], 16, { duration: 0.6 }); }
          }}
          onOpenArea={(a) => {
            map.current?.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
            box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setFoco(null);
            medir(a.bbox);
          }}
        />
        ) : null}
      />
      <DensityConfigModal open={cfgOpen} onClose={() => setCfgOpen(false)} cfg={cfg} canEdit={can('editor')} cells={cells} units={units} dia={dia}
        onSave={(d) => dc.save(d, profile?.name || user?.email)} />
    </div>
  );
}

/** Ouve a posição ao vivo e o trajeto do dia de uma tela em veículo e repassa para o mapa. */
function VehicleFeed({ screen, onData }) {
  const { base } = useSession();
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const pos = useDoc(`${base}/screens/${screen.id}/live/position`);
  const track = useDoc(`${base}/tracks/${screen.id}_${date}`);
  useEffect(() => { onData(screen.id, { pos: pos || null }); }, [pos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onData(screen.id, { points: track?.points || [] }); }, [track]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
