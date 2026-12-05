import { NEWS_TOPICS, NEWS_LAYOUTS } from '@vertice/shared';
import { Input, Select, Toggle, Segmented, PillGroup } from '../ui/kit.jsx';

/**
 * Como as notícias aparecem (com foto, uma por vez, cartões) e o que fica de fora (assuntos,
 * palavras, notícias velhas). Vale para "Notícias (RSS)" e "Manchetes em rotação".
 */
export function NewsFields({ c, set, rotating = false }) {
  return (
    <>
      {!rotating && (
        <Segmented label="Jeito de mostrar" value={c.layout || 'lead'} onChange={(v) => set({ layout: v })}
          options={Object.entries(NEWS_LAYOUTS).map(([value, label]) => ({ value, label }))} />
      )}
      <div className="vx-form-row">
        <Toggle label="Fotos das notícias" checked={c.showImages !== false} onChange={(v) => set({ showImages: v })} />
        <Toggle label="Resumo da notícia" checked={rotating ? !!c.showSummary : c.showSummary !== false} onChange={(v) => set({ showSummary: v })} />
      </div>
      {!rotating && (
        <div className="vx-form-row">
          <Toggle label='Há quanto tempo ("há 20 min")' checked={c.showTime !== false} onChange={(v) => set({ showTime: v })} />
          <Toggle label="QR para ler no celular" checked={!!c.showQr} onChange={(v) => set({ showQr: v })} />
        </div>
      )}
      {!rotating && c.layout === 'carousel' && (
        <Select label="Trocar de notícia a cada" value={String(c.everySec || 10)} onChange={(e) => set({ everySec: Number(e.target.value) })}
          options={[6, 8, 10, 15, 20].map((n) => ({ value: String(n), label: `${n} segundos` }))} />
      )}
      <PillGroup label="Esconder assuntos" value={c.hideTopics || []} onChange={(v) => set({ hideTopics: v })}
        options={Object.entries(NEWS_TOPICS).map(([value, t]) => ({ value, label: t.label }))}
        help="Notícia de crime ou tragédia na TV da loja espanta cliente: por padrão ficam de fora." />
      <div className="vx-form-row">
        <Input label="Só notícias com estas palavras" value={c.include || ''} maxLength={200} onChange={(e) => set({ include: e.target.value })}
          placeholder="Ex.: Recife, Pernambuco, Sport" help="Separe por vírgula. Vazio: todas." />
        <Input label="Nunca mostrar com estas palavras" value={c.exclude || ''} maxLength={200} onChange={(e) => set({ exclude: e.target.value })}
          placeholder="Ex.: concorrente, greve" help="Separe por vírgula." />
      </div>
      <div className="vx-form-row">
        <Select label="Idade máxima da notícia" value={String(c.maxAgeH || 0)} onChange={(e) => set({ maxAgeH: Number(e.target.value) })}
          options={[[0, 'Até 7 dias'], [3, 'Últimas 3 horas'], [6, 'Últimas 6 horas'], [12, 'Últimas 12 horas'], [24, 'Último dia'], [48, 'Últimos 2 dias']].map(([v, l]) => ({ value: String(v), label: l }))} />
        <Toggle label="Só notícias com foto" checked={!!c.withImage} onChange={(v) => set({ withImage: v })} />
      </div>
    </>
  );
}
