import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { normalizeMediaQr, daysAgoISO, localISODate, toCsv, formatDateTime, timeAgo } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol, useById, useNow } from '../data/hooks.js';
import { api } from '../data/api.js';
import { PageHeader, Card, MetricCard, Loading, EmptyState, Segmented, Select, Button, MediaThumb, Table } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const PERIODS = [{ value: '7', label: 'Últimos 7 dias' }, { value: '30', label: 'Últimos 30 dias' }, { value: '90', label: 'Últimos 90 dias' }];
const br = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

/**
 * Leituras do QR na tela: quantas pessoas leram o QR de cada mídia, por tela, por dia e por hora.
 * As leituras ficam no servidor de mídias (sem dado pessoal); aqui só o resumo.
 */
export function QrReport() {
  const { base, companyId, units } = useSession();
  const now = useNow();
  const media = useCol(`${base}/media`);
  const screens = useCol(`${base}/screens`);
  const screenById = useById(screens);
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  const [period, setPeriod] = useState('30');
  const [mediaId, setMediaId] = useState('');
  useEffect(() => {
    let alive = true;
    const load = () => api.qrStats(companyId).then((s) => alive && setStats(s)).catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [companyId]);

  const withQr = useMemo(() => (media || []).filter((m) => normalizeMediaQr(m.qr) || stats?.media?.[m.id]), [media, stats]);
  const from = daysAgoISO(Number(period) - 1);
  const today = localISODate();
  const days = useMemo(() => {
    const out = [];
    for (let i = Number(period) - 1; i >= 0; i--) out.push(daysAgoISO(i));
    return out;
  }, [period, today]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!media || !screens) return <Loading />;
  const header = <PageHeader overline="COMERCIAL" title="Leituras de QR" subtitle="Sua campanha na TV teve resultado? Quantas pessoas leram o QR de cada mídia, em que tela e em que horário." />;
  if (err) return <div className="vx-page">{header}<EmptyState icon="qr" title="Não deu para ler as leituras agora">{err}</EmptyState></div>;
  if (!stats) return <div className="vx-page">{header}<Loading /></div>;
  if (!withQr.length) {
    return (
      <div className="vx-page">{header}
        <EmptyState icon="qr" title="Nenhuma mídia com QR ainda" action={<Link className="vx-btn vx-btn-primary" to="/midias"><Icon name="image" />Abrir Mídias</Link>}>
          Em Mídias, abra Ajustar numa mídia e ligue <b>QR na tela</b>. A TV desenha o QR por cima, e cada leitura aparece aqui, por tela e por horário.
          {stats.unavailable && <><br />As leituras precisam do servidor de mídias configurado.</>}
        </EmptyState>
      </div>
    );
  }

  const sel = mediaId ? withQr.filter((m) => m.id === mediaId) : withQr;
  const sum = { total: 0, unique: 0, byDay: Object.fromEntries(days.map((d) => [d, 0])), hours: Array(24).fill(0), screens: {}, last: 0 };
  for (const m of sel) {
    const q = stats.media?.[m.id];
    if (!q) continue;
    for (const [d, n] of Object.entries(q.days || {})) if (d >= from && d <= today) { sum.byDay[d] = (sum.byDay[d] || 0) + n; sum.total += n; }
    (q.hours || []).forEach((n, h) => { sum.hours[h] += n; });
    for (const [sid, v] of Object.entries(q.screens || {})) {
      const r = sum.screens[sid] || (sum.screens[sid] = { n: 0, last: 0 });
      r.n += v.n; r.last = Math.max(r.last, v.last || 0);
    }
    sum.unique += q.unique || 0;
    sum.last = Math.max(sum.last, q.last || 0);
  }
  const maxDay = Math.max(1, ...Object.values(sum.byDay));
  const maxHour = Math.max(1, ...sum.hours);
  const peak = sum.hours.indexOf(Math.max(...sum.hours));
  const screenRows = Object.entries(sum.screens).map(([id, v]) => ({ id, ...v, screen: screenById.get(id) })).sort((a, b) => b.n - a.n);
  const unitName = (id) => units.find((u) => u.id === id)?.name || '—';
  const mediaRows = withQr.map((m) => ({ m, q: stats.media?.[m.id] || { total: 0 } })).sort((a, b) => (b.q.total || 0) - (a.q.total || 0));

  const csv = () => {
    const rows = [['Dia', 'Leituras'], ...days.map((d) => [d.split('-').reverse().join('/'), sum.byDay[d] || 0])];
    const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `leituras-qr-${today}.csv`;
    a.click();
  };

  return (
    <div className="vx-page">
      {header}
      <div className="vx-toolbar">
        <Segmented value={period} onChange={setPeriod} options={PERIODS} />
        <Select value={mediaId} onChange={(e) => setMediaId(e.target.value)} options={[{ value: '', label: 'Todas as mídias com QR' }, ...withQr.map((m) => ({ value: m.id, label: m.name }))]} />
        <Button icon="download" onClick={csv}>Baixar CSV</Button>
      </div>
      <div className="vx-grid-4">
        <MetricCard icon="qr" label={`Leituras em ${period} dias`} value={fmt(sum.total)} />
        <MetricCard icon="users" label="Aparelhos diferentes" value={fmt(Math.min(sum.unique, sum.total) || 0)} note="estimativa, sem guardar quem leu" />
        <MetricCard icon="screen" label="Telas com leitura" value={screenRows.length} />
        <MetricCard icon="clock" label="Última leitura" value={sum.last ? timeAgo(sum.last, now) : '—'} note={sum.last ? formatDateTime(sum.last) : ''} />
      </div>
      <Card title="Por dia" icon="calendar" iconTone="neutral">
        <div className="vx-qbars" role="img" aria-label="Leituras por dia">
          {days.map((d) => (
            <div key={d} className="vx-qbar" title={`${br(d)}: ${sum.byDay[d] || 0} leituras`}>
              <i style={{ height: `${((sum.byDay[d] || 0) / maxDay) * 100}%` }} />
              {(days.length <= 14 || d.endsWith('01') || d === today) && <span>{br(d)}</span>}
            </div>
          ))}
        </div>
      </Card>
      <div className="vx-grid-2">
        <Card title="Por horário do dia" icon="clock" iconTone="neutral">
          <div className="vx-qbars is-hours" role="img" aria-label="Leituras por hora">
            {sum.hours.map((n, h) => (
              <div key={h} className={`vx-qbar ${h === peak && n ? 'is-peak' : ''}`} title={`${h}h: ${n} leituras`}>
                <i style={{ height: `${(n / maxHour) * 100}%` }} />
                {h % 3 === 0 && <span>{h}h</span>}
              </div>
            ))}
          </div>
          {sum.hours.some(Boolean) && <p className="vx-help">Pico às {peak}h. Use para decidir o horário das próximas campanhas.</p>}
        </Card>
        <Card title="Por tela" icon="screen" iconTone="neutral" pad={false}>
          <Table rows={screenRows} empty="Nenhuma leitura ainda." columns={[
            { key: 'name', label: 'Tela', render: (r) => <b>{r.screen?.name || 'Tela removida'}</b> },
            { key: 'unit', label: 'Local', render: (r) => <span className="vx-faint">{unitName(r.screen?.unitId)}</span> },
            { key: 'n', label: 'Leituras', align: 'right', render: (r) => fmt(r.n) },
            { key: 'last', label: 'Última', render: (r) => <span className="vx-faint">{r.last ? timeAgo(r.last, now) : '—'}</span> },
          ]} />
        </Card>
      </div>
      <Card title="Mídias com QR" icon="image" iconTone="neutral" pad={false}>
        <Table rows={mediaRows} rowKey={(r) => r.m.id} columns={[
          { key: 'm', label: 'Mídia', render: ({ m }) => <span className="vx-row vx-row-tight"><MediaThumb media={m} className="vx-thumb-sm" /><b>{m.name}</b></span> },
          { key: 'dest', label: 'Leva para', render: ({ m }) => <span className="vx-faint vx-ellipsis" style={{ display: 'block', maxWidth: 460 }}>{normalizeMediaQr(m.qr)?.destination || 'QR desligado'}</span> },
          { key: 't', label: 'Leituras (total)', align: 'right', render: ({ q }) => fmt(q.total) },
        ]} />
      </Card>
      <p className="vx-help">Não guardamos IP nem dado pessoal de quem leu (LGPD): só a contagem por mídia, tela, dia e hora. Pré-visualização de link no WhatsApp não conta como leitura.</p>
    </div>
  );
}
