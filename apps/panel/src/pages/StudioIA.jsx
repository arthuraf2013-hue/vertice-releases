// Estúdio com IA: campanha inteira (peças + playlist + grade em rascunho), foto do produto que vira
// oferta (tira o fundo no navegador e escreve o texto) e peça em vários idiomas.
import { useRef, useState } from 'react';
import { STUDIO_TEMPLATES, LANGS, studioFields, daypartLabel } from '@vertice/shared';
import { AppView } from '@vertice/shared/apps';
import { useSession } from '../session.jsx';
import { api } from '../data/api.js';
import { uploadMedia } from '../data/mediaUpload.js';
import { recortarFoto } from '../data/recorte.js';
import { Modal, Button, Input, Select, Toggle, PillGroup } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';


function Mini({ config, image }) {
  return <div className="vx-studio-mini"><AppView app={{ kind: 'studio', config }} imageSrc={image} /></div>;
}

/* ---------------- Campanha inteira com IA ---------------- */

export function CampaignModal({ onClose, onCreated }) {
  const { base, companyId, company, member } = useSession();
  const [f, setF] = useState({ goal: '', products: '', period: '', tone: 'animado', hours: '' });
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (p) => setF((x) => ({ ...x, ...p }));

  const gerar = async () => {
    setErr(''); setBusy(true);
    try {
      const r = await api.aiText(companyId, { mode: 'campaign', ...f, store: company?.name || '', segment: company?.profile || '' });
      // Campo que a IA não preencheu fica vazio (não o exemplo do modelo, como o preço "de").
      const blank = (p) => Object.fromEntries(STUDIO_TEMPLATES[p.template].fields.map(([k, , type, def]) => [k, p.fields[k] ?? (type === 'icon' ? def : '')]));
      setPlan({ ...r, pieces: r.pieces.map((p) => ({ ...p, fields: blank(p), on: true })) });
    } catch (e) { setErr(e.message || 'A IA não respondeu.'); } finally { setBusy(false); }
  };

  const criar = async () => {
    setBusy(true); setErr('');
    try {
      const chosen = plan.pieces.filter((p) => p.on);
      const ids = [];
      for (const p of chosen) {
        ids.push(await api.add(`${base}/media`, {
          type: 'app', name: (p.fields.product || p.fields.title || STUDIO_TEMPLATES[p.template].label).slice(0, 60),
          app: { kind: 'studio', config: { template: p.template, theme: 'brand', colors: null, imageMediaId: '', fields: p.fields } },
          defaultDurationSec: p.seconds || null, sizeBytes: 0, fromCampaign: plan.name, createdAt: api.NOW, updatedAt: api.NOW, createdBy: member?.name || '',
        }));
      }
      const playlistId = await api.add(`${base}/playlists`, {
        name: plan.name.slice(0, 60), notes: `Criada pela Vera: ${f.goal}`.slice(0, 200),
        items: ids.map((mediaId) => ({ mediaId, durationSec: null, validFrom: null, validTo: null })), createdAt: api.NOW, updatedAt: api.NOW,
      });
      await api.add(`${base}/schedules`, {
        name: plan.name.slice(0, 80), status: 'draft', priority: 1, groupIds: [], screenIds: [],
        slots: plan.slots.map((s) => ({ ...s, playlistId })), fallbackPlaylistId: '', fromCampaign: true, createdAt: api.NOW, updatedAt: api.NOW,
      });
      onCreated({ pieces: ids.length, name: plan.name, ticker: plan.ticker });
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} width={1000} icon="sparkles" title="Campanha com IA"
      subtitle="Diga o objetivo e os produtos. A Vera monta as peças, a playlist e a grade (em rascunho, para você conferir antes de publicar)."
      footer={plan
        ? <><Button onClick={() => setPlan(null)}>Voltar</Button><Button variant="primary" icon="check" loading={busy} disabled={!plan.pieces.some((p) => p.on)} onClick={criar}>Criar campanha</Button></>
        : <><Button onClick={onClose}>Cancelar</Button><Button variant="primary" icon="sparkles" loading={busy} disabled={!f.goal.trim()} onClick={gerar}>Montar campanha</Button></>}>
      {!plan ? (
        <div className="vx-form">
          <Input label="Objetivo" value={f.goal} maxLength={200} placeholder="Ex.: vender mais no café da manhã; lançar o açaí; Dia das Mães" onChange={(e) => set({ goal: e.target.value })} />
          <label className="vx-field">
            <span className="vx-label">Produtos e preços (um por linha: Nome | preço)</span>
            <textarea className="vx-input vx-textarea" rows={4} maxLength={600} value={f.products} placeholder={'Pão francês | 0,90\nBolo de rolo | 38,00\nCafé coado | 5,00'} onChange={(e) => set({ products: e.target.value })} />
            <span className="vx-help">Sem preço, a peça sai sem preço: a IA não inventa valores nem condições.</span>
          </label>
          <div className="vx-form-row">
            <Input label="Período" value={f.period} maxLength={80} placeholder="Ex.: dezembro; fins de semana" onChange={(e) => set({ period: e.target.value })} />
            <Input label="Horário da loja" value={f.hours} maxLength={60} placeholder="Ex.: 6h às 20h" onChange={(e) => set({ hours: e.target.value })} />
            <Select label="Tom" value={f.tone} onChange={(e) => set({ tone: e.target.value })} options={['animado', 'elegante', 'direto', 'acolhedor', 'divertido'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />
          </div>
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
        </div>
      ) : (
        <div className="vx-camp">
          <div className="vx-camp-head">
            <Input label="Nome da campanha" value={plan.name} maxLength={60} onChange={(e) => setPlan({ ...plan, name: e.target.value })} />
            <div className="vx-camp-slots">
              <span className="vx-label">Quando passa (grade em rascunho)</span>
              {plan.slots.map((s, i) => <span key={i} className="vx-chip"><Icon name="clock" /> {daypartLabel(s)}</span>)}
            </div>
          </div>
          <div className="vx-camp-pieces">
            {plan.pieces.map((p, i) => (
              <label key={i} className={`vx-camp-piece ${p.on ? 'is-on' : ''}`}>
                <Mini config={{ template: p.template, theme: 'brand', fields: studioFields(p.template, p.fields) }} />
                <span><input type="checkbox" checked={p.on} onChange={(e) => setPlan({ ...plan, pieces: plan.pieces.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} /> {STUDIO_TEMPLATES[p.template].label} · {p.seconds}s</span>
              </label>
            ))}
          </div>
          {plan.ticker && <p className="vx-help"><Icon name="message" /> Sugestão para o letreiro: <b>{plan.ticker}</b> (use em Sobreposições).</p>}
          <p className="vx-help">Confira os textos e os preços. Depois de criada, cada peça pode ser editada aqui no Estúdio, e a grade é publicada em Grades.</p>
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Foto do produto vira oferta ---------------- */

export function PhotoOfferModal({ onClose, onReady }) {
  const { base, companyId, company, member } = useSession();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [product, setProduct] = useState('');
  const [price, setPrice] = useState('');
  const [cut, setCut] = useState(true);
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const inp = useRef(null);

  const pick = (fl) => {
    if (!fl) return;
    if (!/^image\/(jpeg|png|webp)$/.test(fl.type)) { setErr('Use uma foto JPG, PNG ou WebP.'); return; }
    setErr(''); setFile(fl); setPreview(URL.createObjectURL(fl));
    if (!product) setProduct(fl.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 40));
  };

  const montar = async () => {
    setErr('');
    try {
      let img = file;
      let cutout = false;
      let note = '';
      if (cut) {
        setStep('Tirando o fundo da foto…');
        try {
          const r = await recortarFoto(file);
          if (r.ok) { img = r.file; cutout = true; } else note = 'O fundo da foto tem muitos detalhes para recortar sozinho: ela entrou como está. Para recortar, fotografe o produto numa parede ou mesa lisa.';
        } catch { note = 'Não deu para recortar esta foto: ela entrou como está.'; }
      }
      setStep('Enviando a foto…');
      const up = await uploadMedia({ base, file: img, actor: member?.name || '', extra: { fromStudio: true } });
      setStep('Escrevendo o texto…');
      let fields = { badge: 'OFERTA', product: product.trim(), detail: '', price: price.trim(), oldPrice: '', unit: '', footnote: '' };
      try {
        const r = await api.aiText(companyId, { kind: 'offer', product: product.trim(), price: price.trim(), store: company?.name || '' });
        const o = r.options?.[0];
        if (o) fields = { ...fields, badge: o.badge || fields.badge, detail: o.detail || '', footnote: o.footnote || '' };
      } catch { /* sem IA: fica o texto básico */ }
      onReady({ imageMediaId: up.id, imageUrl: up.url, cutout, fields, note });
    } catch (e) {
      setErr(e.message); setStep('');
    }
  };

  return (
    <Modal open onClose={onClose} width={720} icon="image" title="Foto do produto vira oferta"
      subtitle="Envie a foto do celular. O Vértice tira o fundo liso, escreve o texto e monta a arte com o preço."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" icon="sparkles" loading={!!step} disabled={!file || !product.trim()} onClick={montar}>Montar oferta</Button></>}>
      <div className="vx-po">
        <button type="button" className={`vx-po-drop ${preview ? 'has-img' : ''}`} onClick={() => inp.current?.click()}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}>
          {preview ? <img src={preview} alt="" /> : <><Icon name="upload" /><b>Escolher ou arrastar a foto</b><small>JPG, PNG ou WebP</small></>}
        </button>
        <input ref={inp} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => pick(e.target.files?.[0])} />
        <div className="vx-form">
          <Input label="Produto" value={product} maxLength={40} onChange={(e) => setProduct(e.target.value)} />
          <Input label="Preço (R$)" value={price} inputMode="decimal" placeholder="Ex.: 12,90" onChange={(e) => setPrice(e.target.value)} />
          <Toggle label="Tirar o fundo da foto" help="Funciona com o produto sobre fundo liso (parede, mesa, papel). Feito no seu navegador, sem custo." checked={cut} onChange={setCut} />
          {step && <p className="vx-help"><Icon name="sync" /> {step}</p>}
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- Vários idiomas ---------------- */

const TEXT_TYPES = new Set(['text', 'area', 'lines']);

/** Idiomas que se revezam na TV e as traduções (com IA ou à mão). */
export function LangFields({ value, onChange }) {
  const { companyId } = useSession();
  const tpl = STUDIO_TEMPLATES[value.template];
  const langs = value.langs || [];
  const i18n = value.i18n || {};
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const keys = tpl.fields.filter(([, , type]) => TEXT_TYPES.has(type)).map(([k, l]) => [k, l]);
  const traduzir = async () => {
    setErr(''); setBusy(true);
    try {
      const texts = Object.fromEntries(keys.map(([k]) => [k, value.fields[k] || '']).filter(([, v]) => String(v).trim()));
      const r = await api.aiText(companyId, { mode: 'translate', langs, texts });
      onChange({ i18n: { ...i18n, ...r.translations } });
    } catch (e) { setErr(e.message || 'A IA não respondeu.'); } finally { setBusy(false); }
  };
  return (
    <div className="vx-mset-block vx-langs">
      <PillGroup label="Também em (se revezam na TV)" value={langs} onChange={(l) => onChange({ langs: l })}
        options={Object.entries(LANGS).filter(([k]) => k !== 'pt').map(([value, label]) => ({ value, label }))} />
      {langs.length > 0 && (
        <>
          <div className="vx-form-row">
            <Button size="sm" icon="sparkles" loading={busy} onClick={traduzir}>Traduzir com IA</Button>
            <Select aria-label="Troca de idioma" value={String(value.langSec || 15)} onChange={(e) => onChange({ langSec: Number(e.target.value) })}
              options={[8, 10, 15, 20, 30].map((s) => ({ value: String(s), label: `Troca a cada ${s} s` }))} />
          </div>
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
          {langs.map((l) => (
            <details key={l} className="vx-lang-box" open={!i18n[l]}>
              <summary>{LANGS[l]} {i18n[l] ? '· traduzido' : '· sem tradução (não aparece)'}</summary>
              {keys.map(([k, label]) => (
                <Input key={k} label={label} value={i18n[l]?.[k] || ''} placeholder={value.fields[k] || ''}
                  onChange={(e) => onChange({ i18n: { ...i18n, [l]: { ...(i18n[l] || {}), [k]: e.target.value } } })} />
              ))}
            </details>
          ))}
          <p className="vx-help">Preços e números ficam iguais. Turistas e clientes estrangeiros entendem a oferta sem você fazer outra arte.</p>
        </>
      )}
    </div>
  );
}
