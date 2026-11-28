import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  audienceModel, normalizeAudienceSetup, normalizeAdPricing, hoursFor, qrReadsByScreen, priceRange, describePoi,
  VENUE_SEGMENTS, AUDIENCE_PLACEMENTS, AD_PRICING_DEFAULTS, formatMoney, formatDateTime, toCsv, localISODate,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { PageHeader, Card, MetricCard, Loading, Button, Table, Modal, Input, useToast, Chip } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const int = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');
const SOURCE = { ia: 'IA', base: 'modelo', informado: 'informado' };

/** Audiência e preço de cada tela, juntando o que foi estimado (servidor) com a configuração atual. */
export function useAudienceRows({ screens, units, company, qr }) {
  return useMemo(() => {
    if (!screens || !units) return null;
    const pricing = normalizeAdPricing(company.adPricing);
    const reads = qrReadsByScreen(qr || {}, 30);
    return screens.map((s) => {
      const unit = units.find((u) => u.id === s.unitId);
      const setup = normalizeAudienceSetup(s, unit);
      const hours = hoursFor(company, unit, s);
      const place = s.audience?.place || null;
      const model = audienceModel({ setup, poi: place?.poi || {}, population: place?.population, hours, ai: place?.ai, pricing, qrReads: reads[s.id] || 0 });
      return { screen: s, unit, setup, hours, place, model, estimated: !!place, geo: unit?.geo?.lat != null ? unit.geo : null };
    });
  }, [screens, units, company, qr]);
}

/**
 * Audiência: quantas pessoas passam e veem cada tela, o perfil do público e quanto vale anunciar nela.
 * Dados abertos (OpenStreetMap e IBGE) + IA no servidor de mídias; a conta do preço é aqui.
 */
export function Audience() {
  const { base, companyId, company, units, can } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState('');
  const [detail, setDetail] = useState(null);
  const [pricingOpen, setPricingOpen] = useState(false);
  useEffect(() => { api.qrStats(companyId).then(setQr).catch(() => setQr({})); }, [companyId]);
  const rows = useAudienceRows({ screens, units, company, qr });
  if (!rows) return <Loading />;

  const estimate = async (r) => {
    if (!r.geo) throw new Error(`A unidade de "${r.screen.name}" não tem localização. Marque no Mapa de telas.`);
    const place = await api.audienceEstimate(companyId, {
      lat: r.geo.lat, lon: r.geo.lon, name: r.screen.name, unitName: r.unit?.name || '', setup: r.setup, hours: r.hours,
    });
    const keep = { poi: place.poi || null, city: place.city || '', state: place.state || '', population: place.population || null, ai: place.ai || null, sources: place.sources || {}, errors: (place.errors || []).slice(0, 5), at: place.at || Date.now() };
    const m = audienceModel({ setup: r.setup, poi: keep.poi || {}, population: keep.population, hours: r.hours, ai: keep.ai, pricing: company.adPricing, qrReads: r.model.qrReads });
    // O resumo fica na tela (o console da Vetta lê sem refazer a conta).
    await api.update(`${base}/screens/${r.screen.id}`, {
      audience: {
        place: keep, at: Date.now(), unitName: r.unit?.name || '', city: keep.city, segment: r.setup.segment, placement: r.setup.placement,
        passersbyDay: m.passersbyDay, visitorsDay: m.visitorsDay, viewersDay: m.viewersDay, viewersMonth: m.viewersMonth,
        adImpressionsMonth: m.adImpressionsMonth, cpm: m.cpm, pricePerSlot: m.pricePerSlot, adSlots: m.adSlots, screenValueMonth: m.screenValueMonth, profile: m.profile,
        publico: keep.ai?.publico || '',
      },
    });
    return keep;
  };
  const one = async (r) => {
    setBusy(r.screen.id);
    try {
      const k = await estimate(r);
      toast(k.errors.length ? `Estimado com avisos: ${k.errors[0]}` : `Audiência de "${r.screen.name}" estimada.`, k.errors.length ? 'syncing' : undefined);
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(''); }
  };
  const all = async () => {
    setBusy('all');
    let ok = 0;
    const fails = [];
    for (const r of rows) {
      try { await estimate(r); ok += 1; } catch (e) { fails.push(`${r.screen.name}: ${e.message}`); }
    }
    setBusy('');
    toast(fails.length ? `${ok} estimadas. ${fails[0]}` : `${ok} ${ok === 1 ? 'tela estimada' : 'telas estimadas'}.`, fails.length ? 'offline' : undefined);
  };
  const csv = () => {
    const out = [['Tela', 'Código', 'Unidade', 'Onde está', 'Passantes/dia', 'Clientes/dia', 'Espectadores/dia', 'Espectadores/mês', 'Exibições de 1 anúncio/mês', 'Classe A/B %', 'Classe C %', 'Classe D/E %', 'CPM (R$)', 'Inserção/mês (R$)', 'Inserções à venda', 'Valor da tela/mês (R$)', 'Leituras do QR (30 dias)'],
      ...rows.map(({ screen: s, unit, setup, model: m }) => [s.name, s.code, unit?.name || '', AUDIENCE_PLACEMENTS[setup.placement].label, m.passersbyDay, m.visitorsDay, m.viewersDay, m.viewersMonth, m.adImpressionsMonth, m.profile.ab, m.profile.c, m.profile.de, formatMoney(m.cpm), formatMoney(m.pricePerSlot), m.adSlots, formatMoney(m.screenValueMonth), m.qrReads])];
    const blob = new Blob(['﻿' + toCsv(out)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `audiencia-das-telas-${localISODate()}.csv`;
    a.click();
  };

  const tot = rows.reduce((a, r) => ({
    viewers: a.viewers + r.model.viewersMonth,
    value: a.value + r.model.screenValueMonth,
    qr: a.qr + r.model.qrReads,
    est: a.est + (r.estimated ? 1 : 0),
  }), { viewers: 0, value: 0, qr: 0, est: 0 });
  const noGeo = rows.filter((r) => !r.geo);
  const pr = normalizeAdPricing(company.adPricing);

  return (
    <div className="vx-page">
      <PageHeader overline="COMERCIAL" title="Audiência das telas" subtitle="Quantas pessoas passam e veem cada tela, o perfil do público e quanto vale anunciar nela."
        actions={<>
          {can('admin') && <Button icon="edit" onClick={() => setPricingOpen(true)}>Preço por mil</Button>}
          <Button icon="download" onClick={csv}>Baixar CSV</Button>
          {can('editor') && <Button variant="primary" icon="sparkles" loading={busy === 'all'} disabled={!!busy} onClick={all}>Estimar todas</Button>}
        </>} />
      <div className="vx-grid-4">
        <MetricCard icon="users" label="Espectadores por mês" value={int(tot.viewers)} note={`${rows.length} ${rows.length === 1 ? 'tela' : 'telas'}, ${tot.est} com estimativa do entorno`} />
        <MetricCard icon="wallet" label="Valor da rede por mês" value={`R$ ${formatMoney(tot.value)}`} note={`${pr.adShare}% da volta à venda, inserções de ${pr.slotSec} s`} />
        <MetricCard icon="tag" label="Preço por mil (base)" value={`R$ ${formatMoney(pr.cpm)}`} note="Ajustado pelo perfil, pelo tipo de comércio e pela posição" />
        <MetricCard icon="qr" label="Leituras do QR" value={int(tot.qr)} note="Últimos 30 dias, em todas as telas" link="/leituras-qr" linkLabel="Ver leituras" />
      </div>
      {noGeo.length > 0 && (
        <div className="vx-alert vx-alert-sync"><Icon name="map" />
          <span>{noGeo.length === 1 ? `A tela "${noGeo[0].screen.name}" está` : `${noGeo.length} telas estão`} sem localização: a estimativa do entorno precisa da unidade marcada no mapa. <button type="button" className="vx-link" onClick={() => nav('/mapa')}>Abrir o Mapa de telas</button></span>
        </div>
      )}
      <Card title="Por tela" icon="screen" iconTone="neutral" pad={false}>
        <Table rows={rows} rowKey={(r) => r.screen.id} onRowClick={(r) => setDetail(r)} empty="Nenhuma tela pareada." columns={[
          { key: 'name', label: 'Tela', width: 250, sort: (r) => r.screen.name, render: (r) => <div className="vx-cell-stack"><b>{r.screen.name}</b><span className="vx-faint vx-nowrap">{r.unit?.name || 'Sem unidade'} · {AUDIENCE_PLACEMENTS[r.setup.placement].label}</span></div> },
          { key: 'flow', label: 'Passam · clientes (dia)', align: 'right', sort: (r) => r.model.passersbyDay, render: (r) => <span className="vx-nowrap" title={`Passantes: ${SOURCE[r.model.sources.passersby]}. Clientes: ${SOURCE[r.model.sources.visitors]}.`}>{int(r.model.passersbyDay)} · {int(r.model.visitorsDay)}</span> },
          { key: 'view', label: 'Veem/dia', align: 'right', sort: (r) => r.model.viewersDay, render: (r) => <b>{int(r.model.viewersDay)}</b> },
          { key: 'prof', label: 'Público', render: (r) => <ProfileBar p={r.model.profile} /> },
          { key: 'qr', label: 'QR (30 dias)', align: 'right', sort: (r) => r.model.qrReads, render: (r) => (r.model.qrReads ? <span title={`${r.model.qrPerThousand} por mil espectadores`}>{int(r.model.qrReads)}</span> : <span className="vx-faint">0</span>) },
          { key: 'price', label: 'Inserção/mês', align: 'right', sort: (r) => r.model.pricePerSlot, render: (r) => <b>R$ {formatMoney(r.model.pricePerSlot)}</b> },
          { key: 'value', label: 'Tela/mês', align: 'right', sort: (r) => r.model.screenValueMonth, render: (r) => `R$ ${formatMoney(r.model.screenValueMonth)}` },
          { key: 'act', label: '', align: 'right', render: (r) => (can('editor') ? (
            <Button size="sm" icon="sparkles" loading={busy === r.screen.id} disabled={!!busy || !r.geo} onClick={(e) => { e.stopPropagation(); one(r); }}>{r.estimated ? 'Refazer' : 'Estimar'}</Button>
          ) : null) },
        ]} />
      </Card>
      <p className="vx-help">
        Tudo aqui é estimativa: entorno pelo OpenStreetMap, população do município pelo IBGE e a IA lendo esse retrato. Onde a unidade informou o fluxo (Empresa › Unidades › Pessoas por dia), vale o número dela.
        As leituras do QR mostram o engajamento real e ajudam a conferir. Mude onde cada TV está em Telas › (tela) › Audiência.
      </p>
      {detail && <AudienceDetail row={rows.find((r) => r.screen.id === detail.screen.id) || detail} onClose={() => setDetail(null)} onEstimate={can('editor') ? one : null} busy={busy} />}
      {pricingOpen && <PricingEditor onClose={() => setPricingOpen(false)} />}
    </div>
  );
}

export function ProfileBar({ p }) {
  return (
    <span className="vx-profile" title={`Classe A/B ${p.ab}%, C ${p.c}%, D/E ${p.de}%`}>
      <span className="vx-profile-bar"><i className="is-ab" style={{ width: `${p.ab}%` }} /><i className="is-c" style={{ width: `${p.c}%` }} /><i className="is-de" style={{ width: `${p.de}%` }} /></span>
      <small>A/B {p.ab}%</small>
    </span>
  );
}

function AudienceDetail({ row, onClose, onEstimate, busy }) {
  const { screen: s, unit, setup, model: m, place } = row;
  const ai = place?.ai;
  const range = priceRange(m.pricePerSlot);
  return (
    <Modal open onClose={onClose} width={760} icon="users" title={`Audiência de ${s.name}`}
      subtitle={`${unit?.name || 'Sem unidade'} · ${VENUE_SEGMENTS[setup.segment].label} · ${AUDIENCE_PLACEMENTS[setup.placement].label}`}
      footer={<>{onEstimate && <Button icon="sparkles" loading={busy === s.id} disabled={!!busy || !row.geo} onClick={() => onEstimate(row)} className="vx-mr-auto">{row.estimated ? 'Refazer a estimativa' : 'Estimar agora'}</Button>}<Button onClick={onClose}>Fechar</Button></>}>
      <div className="vx-form">
        <div className="vx-info-strip">
          <div><span className="vx-overline">PASSAM NA FRENTE</span><b>{int(m.passersbyDay)}/dia</b></div>
          <div><span className="vx-overline">CLIENTES</span><b>{int(m.visitorsDay)}/dia</b></div>
          <div><span className="vx-overline">VEEM A TELA</span><b>{int(m.viewersDay)}/dia</b></div>
          <div><span className="vx-overline">NO MÊS</span><b>{int(m.viewersMonth)}</b></div>
        </div>
        <div className="vx-aud-grid">
          <div className="vx-aud-box">
            <span className="vx-label">Perfil do público</span>
            <ProfileBar p={m.profile} />
            <p className="vx-help">Classe A/B {m.profile.ab}%, C {m.profile.c}%, D/E {m.profile.de}%{ai?.faixaEtaria ? `. Idade: ${ai.faixaEtaria}` : ''}{ai?.generoPredominante && ai.generoPredominante !== 'equilibrado' ? `, mais ${ai.generoPredominante}` : ''}.</p>
            {ai?.publico && <p>{ai.publico}</p>}
            {ai?.anunciantes?.length > 0 && <div className="vx-row vx-row-wrap">{ai.anunciantes.map((a) => <Chip key={a}>{a}</Chip>)}</div>}
          </div>
          <div className="vx-aud-box">
            <span className="vx-label">Preço sugerido</span>
            <b className="vx-aud-price">R$ {formatMoney(m.pricePerSlot)}<small> por inserção no mês</small></b>
            <p className="vx-help">Para negociar: de R$ {formatMoney(range.min)} a R$ {formatMoney(range.max)}. {int(m.adImpressionsMonth)} exibições vistas por mês ({m.perViewer} por pessoa), CPM de R$ {formatMoney(m.cpm)}. Com {m.adSlots} inserções à venda, a tela vale R$ {formatMoney(m.screenValueMonth)} por mês.</p>
          </div>
        </div>
        <div className="vx-aud-box">
          <span className="vx-label">De onde vêm os números</span>
          {place ? (
            <ul className="vx-list-plain">
              <li><Icon name="map" /> {describePoi(place.poi || {})}.</li>
              <li><Icon name="building" /> {[place.city, place.state].filter(Boolean).join(' - ') || 'Cidade não identificada'}{place.population ? `, ${int(place.population)} habitantes (IBGE, Censo 2022)` : ''}.</li>
              <li><Icon name="sparkles" /> {ai ? `IA (confiança ${ai.confianca}): ${ai.justificativa}` : 'Sem IA nesta estimativa (só o modelo do entorno).'}</li>
              <li><Icon name="clock" /> {m.hoursPerDay} h por dia, {m.daysPerMonth} dias no mês. Estimado {place.at ? formatDateTime(place.at) : ''}.</li>
              {place.errors?.length > 0 && <li className="vx-text-warn"><Icon name="alert" /> {place.errors.join(' · ')}</li>}
            </ul>
          ) : <p className="vx-help">Ainda sem a estimativa do entorno: os números vêm só do tipo de comércio e de onde a TV está.</p>}
          <p className="vx-help">Clientes: {SOURCE[m.sources.visitors]}. Passantes: {SOURCE[m.sources.passersby]}. Perfil: {SOURCE[m.sources.profile]}. QR: {int(m.qrReads)} leituras em 30 dias ({m.qrPerThousand} por mil espectadores).</p>
        </div>
      </div>
    </Modal>
  );
}

function PricingEditor({ onClose }) {
  const { base, company } = useSession();
  const toast = useToast();
  const p = normalizeAdPricing(company.adPricing);
  const [f, setF] = useState({ cpm: String(p.cpm).replace('.', ','), slotSec: String(p.slotSec), cycleSec: String(p.cycleSec), adShare: String(p.adShare) });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.update(base, { adPricing: normalizeAdPricing(f) });
      toast('Preço salvo. Os valores das telas já mudaram.');
      onClose();
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} width={560} icon="tag" title="Preço por mil e inserções"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={save}>Salvar</Button></>}>
      <div className="vx-form">
        <div className="vx-form-row">
          <Input label="CPM base (R$ por mil exibições vistas)" inputMode="decimal" value={f.cpm} onChange={(e) => setF({ ...f, cpm: e.target.value })} help={`Padrão R$ ${AD_PRICING_DEFAULTS.cpm}. Sobe para público A/B, clínicas, academias e salas de espera.`} />
          <Input label="Duração da inserção (s)" inputMode="numeric" value={f.slotSec} onChange={(e) => setF({ ...f, slotSec: e.target.value })} />
        </div>
        <div className="vx-form-row">
          <Input label="Volta da programação (s)" inputMode="numeric" value={f.cycleSec} onChange={(e) => setF({ ...f, cycleSec: e.target.value })} help="Quanto tempo até a mesma mídia passar de novo." />
          <Input label="Parte da volta à venda (%)" inputMode="numeric" value={f.adShare} onChange={(e) => setF({ ...f, adShare: e.target.value })} help="O resto fica para o conteúdo da própria loja." />
        </div>
      </div>
    </Modal>
  );
}
