import { useEffect, useMemo, useState } from 'react';
import { formatMoney, AUDIENCE_PLACEMENTS, VENUE_SEGMENTS, priceRange, toCsv, localISODate } from '@vertice/shared';
import { api } from '../data/api.js';
import { Card, Table, Button, MetricCard, Loading, EmptyState, Select } from '../ui/kit.jsx';
import { ProfileBar } from './Audience.jsx';

const int = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');

/**
 * Audiência da rede (console da Vetta): o inventário de telas de todos os clientes com espectadores,
 * perfil e o valor sugerido, para vender mídia em várias telas de uma vez. Usa o resumo que cada
 * cliente gravou na tela ao estimar (Comercial › Audiência).
 */
export function ConsoleAudience({ d }) {
  const [screens, setScreens] = useState(null);
  const [company, setCompany] = useState('');
  const [city, setCity] = useState('');
  const [segment, setSegment] = useState('');
  useEffect(() => api.watchGroup('screens', (list) => setScreens(list.map((s) => ({ ...s, cid: s.path?.split('/')[1] }))), () => setScreens([])), []);
  const rows = useMemo(() => (screens || [])
    .filter((s) => s.audience?.viewersDay)
    .map((s) => ({ ...s, companyName: d?.byId.get(s.cid)?.name || s.cid, a: s.audience }))
    .sort((x, y) => (y.a.screenValueMonth || 0) - (x.a.screenValueMonth || 0)), [screens, d]);
  if (!screens) return <Loading />;
  const cities = [...new Set(rows.map((r) => r.a.city).filter(Boolean))].sort();
  const companies = [...new Map(rows.map((r) => [r.cid, r.companyName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const view = rows.filter((r) => (!company || r.cid === company) && (!city || r.a.city === city) && (!segment || r.a.segment === segment));
  const tot = view.reduce((t, r) => ({ viewers: t.viewers + (r.a.viewersMonth || 0), value: t.value + (r.a.screenValueMonth || 0), imp: t.imp + (r.a.adImpressionsMonth || 0), slot: t.slot + (r.a.pricePerSlot || 0) }), { viewers: 0, value: 0, imp: 0, slot: 0 });
  const range = priceRange(tot.slot);
  const csv = () => {
    const out = [['Cliente', 'Tela', 'Código', 'Unidade', 'Cidade', 'Comércio', 'Onde está', 'Espectadores/dia', 'Espectadores/mês', 'Classe A/B %', 'CPM (R$)', 'Inserção/mês (R$)', 'Valor da tela/mês (R$)', 'Público'],
      ...view.map((r) => [r.companyName, r.name, r.code, r.a.unitName, r.a.city, VENUE_SEGMENTS[r.a.segment]?.label || '', AUDIENCE_PLACEMENTS[r.a.placement]?.label || '', r.a.viewersDay, r.a.viewersMonth, r.a.profile?.ab ?? '', formatMoney(r.a.cpm), formatMoney(r.a.pricePerSlot), formatMoney(r.a.screenValueMonth), r.a.publico || ''])];
    const blob = new Blob(['﻿' + toCsv(out)], { type: 'text/csv;charset=utf-8' });
    const el = document.createElement('a');
    el.href = URL.createObjectURL(blob);
    el.download = `audiencia-da-rede-${localISODate()}.csv`;
    el.click();
  };

  return (
    <>
      <div className="vx-grid-4">
        <MetricCard icon="screen" label="Telas com audiência" value={int(view.length)} note={`de ${int(screens.length)} telas na rede`} />
        <MetricCard icon="users" label="Espectadores por mês" value={int(tot.viewers)} />
        <MetricCard icon="wallet" label="Inventário por mês" value={`R$ ${formatMoney(tot.value)}`} note="Todas as inserções à venda" />
        <MetricCard icon="tag" label="1 inserção em todas" value={`R$ ${formatMoney(tot.slot)}`} note={`Para negociar: R$ ${formatMoney(range.min)} a R$ ${formatMoney(range.max)} por mês`} />
      </div>
      <Card title="Telas da rede" icon="users" iconTone="neutral" pad={false}
        actions={<div className="vx-row vx-row-wrap">
          <Select aria-label="Cliente" value={company} onChange={(e) => setCompany(e.target.value)} options={[{ value: '', label: 'Todos os clientes' }, ...companies.map(([value, label]) => ({ value, label }))]} />
          <Select aria-label="Cidade" value={city} onChange={(e) => setCity(e.target.value)} options={[{ value: '', label: 'Todas as cidades' }, ...cities.map((c) => ({ value: c, label: c }))]} />
          <Select aria-label="Comércio" value={segment} onChange={(e) => setSegment(e.target.value)} options={[{ value: '', label: 'Todo tipo de comércio' }, ...Object.entries(VENUE_SEGMENTS).map(([value, v]) => ({ value, label: v.label }))]} />
          <Button size="sm" icon="download" onClick={csv}>CSV</Button>
        </div>}>
        {!view.length ? (
          <EmptyState icon="users" title="Nenhuma tela com audiência">Os clientes estimam em Comercial › Audiência; o resumo aparece aqui.</EmptyState>
        ) : (
          <Table rows={view} limit={200} columns={[
            { key: 'c', label: 'Cliente', sort: (r) => r.companyName, render: (r) => <b>{r.companyName}</b> },
            { key: 'n', label: 'Tela', render: (r) => <div className="vx-cell-stack"><span>{r.name}</span><span className="vx-faint">{[r.a.unitName, r.a.city].filter(Boolean).join(' · ')}</span></div> },
            { key: 'p', label: 'Onde está', render: (r) => <span className="vx-faint">{AUDIENCE_PLACEMENTS[r.a.placement]?.label || '—'}</span> },
            { key: 'v', label: 'Veem/dia', align: 'right', sort: (r) => r.a.viewersDay, render: (r) => int(r.a.viewersDay) },
            { key: 'pr', label: 'Público', render: (r) => (r.a.profile ? <ProfileBar p={r.a.profile} /> : '—') },
            { key: 'cpm', label: 'CPM', align: 'right', sort: (r) => r.a.cpm, render: (r) => <span className="vx-nowrap">R$ {formatMoney(r.a.cpm)}</span> },
            { key: 's', label: 'Inserção/mês', align: 'right', sort: (r) => r.a.pricePerSlot, render: (r) => <b>R$ {formatMoney(r.a.pricePerSlot)}</b> },
            { key: 'val', label: 'Valor/mês', align: 'right', sort: (r) => r.a.screenValueMonth, render: (r) => `R$ ${formatMoney(r.a.screenValueMonth)}` },
          ]} />
        )}
      </Card>
    </>
  );
}
