import { formatBytes, formatMoney, platformPlans } from '@vertice/shared';
import { Input } from './kit.jsx';
import { Icon } from './Icon.jsx';

const money = (n) => (n ? `R$ ${formatMoney(n)}` : 'preço a combinar');
const br = (n) => Number(n).toFixed(2).replace('.', ',');
const num = (v) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0;

/** Valores do formulário a partir da empresa. */
export function planFormFrom(company, settings) {
  const list = platformPlans(settings);
  const p = list.find((x) => x.id === company?.plan) || list.find((x) => x.id === 'start') || list[0];
  return {
    plan: p.id,
    screenLimit: String(company?.screenLimit || p.screens),
    storageGB: String(Math.round(((company?.storageQuotaMB || p.storageMB) / 1024) * 100) / 100).replace('.', ','),
    monthlyPrice: company?.monthlyPrice ? br(company.monthlyPrice) : (p.price ? br(p.price) : ''),
  };
}

/** Campos da empresa a partir do formulário. */
export function planFormPatch(f) {
  return {
    plan: f.plan,
    screenLimit: Math.max(1, Math.round(num(f.screenLimit)) || 1),
    storageQuotaMB: Math.max(256, Math.round(Number(String(f.storageGB).replace(',', '.')) * 1024) || 1024),
    monthlyPrice: Math.max(0, num(f.monthlyPrice)),
  };
}

/**
 * Escolha do plano de um cliente: cartões do catálogo (preço sugerido, telas, armazenamento) e, embaixo,
 * telas, armazenamento e mensalidade, que vêm do plano e podem ser personalizados para este cliente.
 */
export function PlanPicker({ value, onChange, settings, usage, disabled }) {
  const plans = platformPlans(settings).filter((p) => p.active || p.id === value.plan);
  const cur = plans.find((p) => p.id === value.plan);
  const set = (patch) => onChange({ ...value, ...patch });
  const pick = (p) => set({
    plan: p.id, screenLimit: String(p.screens), storageGB: String(Math.round((p.storageMB / 1024) * 100) / 100).replace('.', ','),
    monthlyPrice: p.price ? br(p.price) : value.monthlyPrice,
  });
  const custom = cur && [
    num(value.screenLimit) !== cur.screens && 'telas',
    Math.round(Number(String(value.storageGB).replace(',', '.')) * 1024) !== cur.storageMB && 'armazenamento',
    cur.price && num(value.monthlyPrice) !== cur.price && 'mensalidade',
  ].filter(Boolean);
  return (
    <div className="vx-planpick">
      <div className="vx-planpick-grid" role="radiogroup" aria-label="Plano">
        {plans.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={value.plan === p.id} disabled={disabled}
            className={`vx-planpick-card ${value.plan === p.id ? 'is-on' : ''}`} onClick={() => pick(p)}>
            <span className="vx-planpick-top"><b>{p.name}</b>{value.plan === p.id && <Icon name="check" />}</span>
            <span className="vx-planpick-price">{money(p.price)}{p.price ? <small>/mês</small> : null}</span>
            <span>{p.screens} {p.screens === 1 ? 'tela' : 'telas'} · {formatBytes(p.storageMB * 1024 * 1024)}</span>
            {!p.active && <small className="vx-faint">fora de venda</small>}
          </button>
        ))}
      </div>
      <div className="vx-form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <Input label="Telas" type="number" min={1} value={value.screenLimit} disabled={disabled} onChange={(e) => set({ screenLimit: e.target.value })}
          help={usage ? `${usage.screens ?? '?'} em uso${cur && num(value.screenLimit) !== cur.screens ? `, plano: ${cur.screens}` : ''}` : (cur ? `Plano: ${cur.screens}` : '')} />
        <Input label="Mídias (GB)" inputMode="decimal" value={value.storageGB} disabled={disabled} onChange={(e) => set({ storageGB: e.target.value })}
          help={usage ? `${formatBytes(usage.bytes || 0)} em uso` : (cur ? `Plano: ${formatBytes(cur.storageMB * 1024 * 1024)}` : '')} />
        <Input label="Mensalidade (R$)" inputMode="decimal" value={value.monthlyPrice} disabled={disabled} onChange={(e) => set({ monthlyPrice: e.target.value })}
          placeholder={cur?.price ? br(cur.price) : '189,90'} help={cur?.price ? `Sugerido: ${money(cur.price)}` : 'Sem preço sugerido'} />
      </div>
      {custom?.length > 0 && <p className="vx-help vx-planpick-custom"><Icon name="edit" />Personalizado para este cliente: {custom.join(', ')}.</p>}
    </div>
  );
}
