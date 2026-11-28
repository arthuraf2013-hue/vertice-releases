import { useMemo, useState } from 'react';
import { energyReport, normalizeEnergy, ENERGY_DEFAULTS, daysAgoISO, localISODate, toCsv, formatMoney } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { PageHeader, Card, MetricCard, Loading, Segmented, Button, Table, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const PERIODS = [{ value: '7', label: '7 dias' }, { value: '30', label: '30 dias' }, { value: '90', label: '90 dias' }];
const num = (n, d = 1) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Energia das telas: quanto as TVs ficam ligadas, quanto gastam (estimado) e quanto disso é com a
 * loja fechada. As TVs contam os minutos ligadas e mandam junto com as exibições do dia.
 */
export function Energy() {
  const { base, company, can, units } = useSession();
  const toast = useToast();
  const [period, setPeriod] = useState('30');
  const from = daysAgoISO(Number(period) - 1);
  const to = localISODate();
  const stats = useCol(`${base}/playStats`, { where: [['date', '>=', from], ['date', '<=', to]] });
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const [cfg, setCfg] = useState(() => {
    const e = normalizeEnergy(company.energy);
    return { tariff: String(e.tariff).replace('.', ','), watts: String(e.watts), co2: String(e.co2).replace('.', ',') };
  });
  const [watts, setWatts] = useState({}); // potência por tela em edição
  const [busy, setBusy] = useState(false);
  const r = useMemo(() => (stats && screens ? energyReport(stats, screens, company.energy) : null), [stats, screens, company.energy]);
  if (!r) return <Loading />;

  const saveCfg = async () => {
    setBusy(true);
    try {
      const e = normalizeEnergy({ tariff: cfg.tariff, watts: cfg.watts, co2: cfg.co2 });
      const ops = [{ op: 'update', path: base, data: { energy: e } }];
      for (const [id, w] of Object.entries(watts)) {
        const n = Math.round(Number(w));
        ops.push({ op: 'update', path: `${base}/screens/${id}`, data: { powerW: Number.isFinite(n) && n >= 5 && n <= 2000 ? n : null } });
      }
      await api.batch(ops);
      setWatts({});
      toast('Valores salvos. O relatório já usa os novos números.');
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const csv = () => {
    const rows = [['Tela', 'Código', 'Horas ligadas', 'Potência (W)', 'kWh', 'CO2 (kg)', 'Custo (R$)', 'Fora do expediente (h)', 'Fora do expediente (kWh)', 'Fora do expediente (R$)'],
      ...r.rows.map((x) => [x.name, x.code, num(x.hours), x.watts, num(x.kwh, 2), num(x.co2, 2), num(x.cost, 2), num(x.closedHours), num(x.closedKwh, 2), num(x.closedCost, 2)])];
    const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `energia-das-telas-${to}.csv`;
    a.click();
  };
  const maxDay = Math.max(0.01, ...r.days.map((d) => d.kwh));
  const unitName = (id) => units.find((u) => u.id === id)?.name || '—';
  const closedPct = r.totals.kwh ? Math.round((r.totals.closedKwh / r.totals.kwh) * 100) : 0;

  return (
    <div className="vx-page">
      <PageHeader overline="GESTÃO" title="Energia das telas" subtitle="Quanto as suas TVs ficam ligadas, quanto gastam e quanto disso é com a loja fechada."
        actions={<><Segmented value={period} onChange={setPeriod} options={PERIODS} /><Button icon="download" onClick={csv}>Baixar CSV</Button></>} />
      <div className="vx-grid-4">
        <MetricCard icon="clock" label="Horas ligadas" value={num(r.totals.hours, 0)} note={`${r.rows.length} ${r.rows.length === 1 ? 'tela' : 'telas'} com dados`} />
        <MetricCard icon="bolt" label="Consumo" value={`${num(r.totals.kwh, 1)} kWh`} note={`R$ ${formatMoney(r.totals.cost)} no período`} />
        <MetricCard icon="leaf" label="CO₂ estimado" value={`${num(r.totals.co2, 2)} kg`} />
        <MetricCard icon="door" label="Fora do expediente" value={`${num(r.totals.closedKwh, 1)} kWh`} dot={closedPct > 10 ? 'warn' : 'online'} note={`${closedPct}% do consumo · R$ ${formatMoney(r.totals.closedCost)}`} />
      </div>
      {r.totals.closedKwh > 0 && (
        <div className="vx-alert vx-alert-sync"><Icon name="door" />
          <span>Com a loja fechada as TVs gastaram {num(r.totals.closedKwh, 1)} kWh (R$ {formatMoney(r.totals.closedCost)}). O player escurece a tela fora do horário, mas só o aparelho desligado economiza de verdade: use o temporizador da TV ou uma tomada com timer.</span>
        </div>
      )}
      <Card title="Consumo por dia (kWh)" icon="chart" iconTone="neutral">
        {!r.days.length ? <p className="vx-help">Ainda sem dados no período.</p> : (
          <div className="vx-qbars" role="img" aria-label="Consumo por dia">
            {r.days.map((d) => (
              <div key={d.date} className="vx-qbar" title={`${br(d.date)}: ${num(d.kwh, 2)} kWh, ${num(d.closedKwh, 2)} fora do expediente`}>
                <i style={{ height: `${(d.kwh / maxDay) * 100}%` }}><b style={{ height: `${d.kwh ? (d.closedKwh / d.kwh) * 100 : 0}%` }} /></i>
                {(r.days.length <= 14 || d.date.endsWith('01') || d.date === to) && <span>{br(d.date)}</span>}
              </div>
            ))}
          </div>
        )}
        <p className="vx-help"><span className="vx-legend is-on" /> Dentro do expediente <span className="vx-legend is-off" /> Fora do expediente</p>
      </Card>
      <Card title="Por tela" icon="screen" iconTone="neutral" pad={false}>
        <Table rows={r.rows} rowKey={(x) => x.screenId} empty="Nenhuma tela mandou dados ainda." columns={[
          { key: 'name', label: 'Tela', render: (x) => <b>{x.name}</b> },
          { key: 'unit', label: 'Local', render: (x) => <span className="vx-faint">{unitName(x.unitId)}</span> },
          { key: 'hours', label: 'Horas ligadas', align: 'right', render: (x) => num(x.hours) },
          { key: 'watts', label: 'Potência (W)', align: 'right', width: 120, render: (x) => (can('admin') ? (
            <input className="vx-input vx-input-sm vx-num" inputMode="numeric" value={watts[x.screenId] ?? x.watts} aria-label={`Potência de ${x.name}`} onChange={(e) => setWatts({ ...watts, [x.screenId]: e.target.value })} />
          ) : x.watts) },
          { key: 'kwh', label: 'kWh', align: 'right', render: (x) => num(x.kwh, 2) },
          { key: 'co2', label: 'CO₂ (kg)', align: 'right', render: (x) => num(x.co2, 2) },
          { key: 'cost', label: 'Custo', align: 'right', render: (x) => `R$ ${formatMoney(x.cost)}` },
          { key: 'closed', label: 'Fora do expediente', align: 'right', render: (x) => <span className={x.closedKwh ? 'vx-text-warn' : 'vx-faint'}>{num(x.closedHours)} h · {num(x.closedKwh, 2)} kWh</span> },
        ]} />
      </Card>
      {can('admin') && (
        <Card title="Valores da conta" icon="edit" iconTone="neutral">
          <div className="vx-form">
            <div className="vx-form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <label className="vx-field"><span className="vx-label">Tarifa (R$ por kWh)</span><input className="vx-input" inputMode="decimal" value={cfg.tariff} onChange={(e) => setCfg({ ...cfg, tariff: e.target.value })} /><span className="vx-help">Veja na conta de luz (com impostos).</span></label>
              <label className="vx-field"><span className="vx-label">Potência padrão da TV (W)</span><input className="vx-input" inputMode="numeric" value={cfg.watts} onChange={(e) => setCfg({ ...cfg, watts: e.target.value })} /><span className="vx-help">Na etiqueta da TV. 43" a 50" + TV box: cerca de {ENERGY_DEFAULTS.watts} W.</span></label>
              <label className="vx-field"><span className="vx-label">CO₂ por kWh (kg)</span><input className="vx-input" inputMode="decimal" value={cfg.co2} onChange={(e) => setCfg({ ...cfg, co2: e.target.value })} /><span className="vx-help">Fator médio da rede elétrica; ajuste se tiver o do ano.</span></label>
            </div>
            <div><Button variant="primary" loading={busy} onClick={saveCfg}>Salvar valores{Object.keys(watts).length ? ` e ${Object.keys(watts).length} potência(s)` : ''}</Button></div>
          </div>
        </Card>
      )}
      <p className="vx-help">Estimativa a partir das horas reais com o player rodando (player 0.3.9 ou mais novo). {r.missing.length ? `Sem dados ainda: ${r.missing.map((s) => s.name).join(', ')}.` : ''}</p>
    </div>
  );
}
