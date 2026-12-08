// Campos do editor dos apps do lote 1: roleta, sorteio, placar, meta, ônibus, voos, igreja,
// refeitório, encomendas e visitantes.
import { useState } from 'react';
import { parsePrizes, parseBusLines, nextDepartures, parseVerses, parseCanteen, sheetCsvUrl, cellRef, WEEK_KEYS, parseKiosk } from '@vertice/shared';
import { Input, Select, Toggle, Segmented, Button } from '../ui/kit.jsx';
import { PhotoField } from './MoreFields.jsx';
import { api } from '../data/api.js';
import { useSession } from '../session.jsx';

/** Foto da biblioteca guardada noutro campo (moldura, mapa). */
const PhotoAs = ({ c, set, field, ...rest }) => <PhotoField c={{ imageMediaId: c[field] || '' }} set={(p) => set({ [field]: p.imageMediaId })} {...rest} />;

function PlaceSearch({ c, set }) {
  const { companyId } = useSession();
  const [q, setQ] = useState(c.placeName || '');
  const [st, setSt] = useState({ busy: false, list: null, err: '' });
  const search = async () => {
    setSt({ busy: true, list: null, err: '' });
    try { setSt({ busy: false, list: (await api.reviewsSearch(companyId, q)).places || [], err: '' }); } catch (e) { setSt({ busy: false, list: null, err: e.message }); }
  };
  return (
    <div className="vx-field">
      <div className="vx-form-row">
        <Input label="Sua empresa no Google" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome e bairro, ex.: Padaria Boa Massa Boa Viagem" />
        <Button onClick={search} loading={st.busy} icon="search" disabled={q.trim().length < 3}>Procurar</Button>
      </div>
      {st.err && <span className="vx-help vx-warn-text">{st.err}</span>}
      {st.list && (st.list.length ? (
        <div className="vx-place-list">
          {st.list.map((p) => (
            <button type="button" key={p.id} className={c.placeId === p.id ? 'is-on' : ''} onClick={() => { set({ placeId: p.id, placeName: p.name }); setSt({ ...st, list: null }); setQ(p.name); }}>
              <b>{p.name}</b><span>{p.address}</span>{p.rating ? <small>★ {p.rating} · {p.total} avaliações</small> : null}
            </button>
          ))}
        </div>
      ) : <span className="vx-help">Nada encontrado. Tente com o bairro ou a cidade.</span>)}
      {c.placeId && !st.list && <span className="vx-help">Escolhido: <b>{c.placeName || c.placeId}</b></span>}
    </div>
  );
}

const Area = ({ label, value, onChange, rows = 5, placeholder, help, max = 4000 }) => (
  <label className="vx-field">
    <span className="vx-label">{label}</span>
    <textarea className="vx-input vx-textarea" rows={rows} value={value || ''} maxLength={max} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    {help && <span className="vx-help">{help}</span>}
  </label>
);

export function LiveAppFields({ kind, c, set }) {
  switch (kind) {
    case 'wheel': {
      const prizes = parsePrizes(c.prizes);
      const total = prizes.reduce((a, p) => a + p.weight, 0) || 1;
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <Area label="Prêmios (um por linha)" value={c.prizes} onChange={(prizes) => set({ prizes })} rows={6}
            placeholder={'10% de desconto | 2 | cupom\nCafé grátis | 1 | cupom\nNão foi dessa vez | 3'}
            help={`Nome | chance | cupom. Chance maior sai mais. "cupom" gera um código para resgatar no caixa. ${prizes.length ? `Chances: ${prizes.map((p) => `${p.label} ${Math.round((p.weight / total) * 100)}%`).join(' · ')}` : ''}`} />
          <div className="vx-form-row">
            <Select label="Giros por pessoa por dia" value={String(c.perDay)} onChange={(e) => set({ perDay: Number(e.target.value) })} options={[1, 2, 3, 5].map((n) => ({ value: String(n), label: String(n) }))} />
            <Select label="Cupom vale por" value={String(c.validDays)} onChange={(e) => set({ validDays: Number(e.target.value) })} options={[1, 3, 7, 15, 30].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'dia' : 'dias'}` }))} />
          </div>
          <Toggle label="Roleta aberta" help="Fechada, a página do QR avisa e não deixa girar." checked={c.open !== false} onChange={(open) => set({ open })} />
        </>
      );
    }
    case 'raffle':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <Input label="Prêmio (opcional)" value={c.prize} maxLength={80} onChange={(e) => set({ prize: e.target.value })} placeholder="Ex.: Uma cesta de Natal" />
          <Area label="Nomes (opcional, um por linha)" value={c.names} onChange={(names) => set({ names })} rows={5} help="Junto com quem se inscrever pelo QR. Nomes repetidos contam uma vez." />
          <Toggle label="Inscrição pelo QR Code" help="A TV mostra o QR; cada celular se inscreve uma vez." checked={c.allowJoin !== false} onChange={(allowJoin) => set({ allowJoin })} />
        </>
      );
    case 'scoreboard':
      return (
        <>
          <Input label="Título (opcional)" value={c.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Final do torneio de futsal" />
          <div className="vx-form-row">
            <Input label="Time da esquerda" value={c.teamA} maxLength={30} onChange={(e) => set({ teamA: e.target.value })} />
            <Input label="Cor" type="color" value={c.colorA} onChange={(e) => set({ colorA: e.target.value })} />
          </div>
          <div className="vx-form-row">
            <Input label="Time da direita" value={c.teamB} maxLength={30} onChange={(e) => set({ teamB: e.target.value })} />
            <Input label="Cor" type="color" value={c.colorB} onChange={(e) => set({ colorB: e.target.value })} />
          </div>
          <p className="vx-help">Gols, tempo e período você muda pelo celular em Operação › Ao vivo › Placar.</p>
        </>
      );
    case 'goal':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <Input label="Frase (opcional)" value={c.subtitle} maxLength={100} onChange={(e) => set({ subtitle: e.target.value })} placeholder="Ex.: Campanha do agasalho até 30/06" />
          <div className="vx-form-row">
            <Input label="Meta" type="number" min="1" value={c.target} onChange={(e) => set({ target: Number(e.target.value) })} />
            <Select label="Unidade" value={c.unit} onChange={(e) => set({ unit: e.target.value })} options={[{ value: 'R$', label: 'Reais (R$)' }, { value: '', label: 'Número' }, { value: 'kg', label: 'kg' }, { value: 'itens', label: 'itens' }, { value: 'pessoas', label: 'pessoas' }, { value: '%', label: '%' }]} />
          </div>
          <Segmented label="Valor atual vem de" value={c.source} onChange={(source) => set({ source })} options={[{ value: 'manual', label: 'Do celular (Ao vivo)' }, { value: 'sheet', label: 'Planilha do Google' }]} />
          {c.source === 'sheet' && (
            <div className="vx-form-row">
              <Input label="Link da planilha (publicada)" value={c.sheetUrl} onChange={(e) => set({ sheetUrl: e.target.value })} placeholder="https://docs.google.com/spreadsheets/…" />
              <Input label="Célula" value={c.cell} maxLength={6} onChange={(e) => set({ cell: e.target.value.toUpperCase() })} help="Ex.: B2" />
            </div>
          )}
          <Toggle label="Mostrar QR do Pix" help="Para doações e campanhas." checked={!!c.showPix} onChange={(showPix) => set({ showPix })} />
          {c.showPix && (
            <div className="vx-form-row">
              <Input label="Chave Pix" value={c.pixKey} onChange={(e) => set({ pixKey: e.target.value })} />
              <Input label="Nome do recebedor" value={c.pixName} onChange={(e) => set({ pixName: e.target.value })} />
              <Input label="Cidade" value={c.pixCity} onChange={(e) => set({ pixCity: e.target.value })} />
            </div>
          )}
        </>
      );
    case 'bus': {
      const lines = parseBusLines(c.list);
      const next = nextDepartures(lines, new Date(), 1)[0];
      return (
        <>
          <div className="vx-form-row">
            <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
            <Input label="Parada (opcional)" value={c.stop} maxLength={60} onChange={(e) => set({ stop: e.target.value })} placeholder="Ex.: Parada da Av. Agamenon" />
          </div>
          <Area label="Linhas e horários (uma linha por linha de ônibus)" value={c.list} onChange={(list) => set({ list })} rows={7}
            placeholder={'seg a sex | 060 Cid. Universitária | Derby | 05:30 06:10 a cada 20 min até 22:00\nsab | 033 Boa Viagem | Centro | 07:00 08:00 09:00\ntodo dia | Transfer aeroporto | Aeroporto | 06:00 a cada 60 min até 23:00'}
            help={`Dias (opcional) | linha | destino | horários. "a cada N min até HH:MM" completa a tabela. ${lines.length ? `${lines.length} linha(s). Próxima: ${next ? `${next.name} às ${next.time}` : 'nenhuma nas próximas horas'}.` : ''}`} />
          <Select label="Saídas na tela" value={String(c.show)} onChange={(e) => set({ show: Number(e.target.value) })} options={[4, 6, 8].map((n) => ({ value: String(n), label: String(n) }))} />
        </>
      );
    }
    case 'flights':
      return (
        <>
          <div className="vx-form-row">
            <Input label="Aeroporto (código IATA)" value={c.airport} maxLength={3} onChange={(e) => set({ airport: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} help="Ex.: REC (Recife), GRU, BSB, SSA." />
            <Segmented label="Mostrar" value={c.direction} onChange={(direction) => set({ direction })} options={[{ value: 'departures', label: 'Partidas' }, { value: 'arrivals', label: 'Chegadas' }]} />
          </div>
          <Input label="Título (opcional)" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
          <p className="vx-help">Os dados vêm do AeroDataBox pelo servidor do Vértice (atualiza a cada 5 minutos). Precisa da chave AERODATABOX_KEY no servidor.</p>
        </>
      );
    case 'church': {
      const v = parseVerses(c.verses);
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <Area label="Versículos (um por linha)" value={c.verses} onChange={(verses) => set({ verses })} rows={5}
            placeholder={'Texto do versículo — Livro capítulo:versículo (tradução)'}
            help={`Um muda a cada dia, igual em todas as telas. Use a tradução da sua igreja. ${v.length ? `${v.length} versículo(s).` : ''}`} />
          <Area label="Avisos da semana (um por linha)" value={c.notices} onChange={(notices) => set({ notices })} rows={4} placeholder={'Culto de jovens no sábado às 19h\nEnsaio do coral na quinta às 20h'} />
          <div className="vx-form-row">
            <Input label="Chave Pix (opcional)" value={c.pixKey} onChange={(e) => set({ pixKey: e.target.value })} />
            <Input label="Nome do recebedor" value={c.pixName} onChange={(e) => set({ pixName: e.target.value })} />
            <Input label="Cidade" value={c.pixCity} onChange={(e) => set({ pixCity: e.target.value })} />
          </div>
          <div className="vx-form-row">
            <Input label="Texto do Pix" value={c.pixLabel} maxLength={40} onChange={(e) => set({ pixLabel: e.target.value })} />
            <Select label="Trocar a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={[8, 12, 20, 30].map((n) => ({ value: String(n), label: `${n} segundos` }))} />
          </div>
        </>
      );
    }
    case 'canteen': {
      const w = parseCanteen(c.list);
      return (
        <>
          <div className="vx-form-row">
            <Input label="Título" value={c.title} maxLength={40} onChange={(e) => set({ title: e.target.value })} />
            <Input label="Refeição" value={c.meal} maxLength={20} onChange={(e) => set({ meal: e.target.value })} />
          </div>
          <Area label="Cardápio da semana" value={c.list} onChange={(list) => set({ list })} rows={7}
            placeholder={'seg: Arroz, feijão, frango grelhado, salada; Sobremesa: fruta\nter: Macarrão, carne moída, salada; Sobremesa: gelatina\nqua: …'}
            help={`Um dia por linha. Vírgula separa os pratos; ";" separa grupos como "Sobremesa: …". ${Object.keys(w).length ? `Dias preenchidos: ${Object.keys(w).map((d) => WEEK_KEYS[d][1]).join(', ')}.` : ''}`} />
          <Toggle label="Mostrar o de amanhã no rodapé" checked={c.showTomorrow !== false} onChange={(showTomorrow) => set({ showTomorrow })} />
        </>
      );
    }
    case 'parcels':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} />
          <Select label="Mostrar encomendas dos últimos" value={String(c.hours)} onChange={(e) => set({ hours: Number(e.target.value) })} options={[24, 48, 72, 168].map((n) => ({ value: String(n), label: n === 168 ? '7 dias' : `${n / 24} ${n === 24 ? 'dia' : 'dias'}` }))} />
          <Toggle label="Só o primeiro nome e a inicial" help="Ex.: Ana S. Protege a privacidade dos moradores." checked={c.hideNames !== false} onChange={(hideNames) => set({ hideNames })} />
          <p className="vx-help">A portaria registra pelo celular em Operação › Ao vivo › Encomendas.</p>
        </>
      );
    case 'visitors':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} />
          <Input label="Frase de espera" value={c.subtitle} maxLength={80} onChange={(e) => set({ subtitle: e.target.value })} />
          <Area label="Pessoas ou setores (opcional, um por linha)" value={c.hosts} onChange={(hosts) => set({ hosts })} rows={3} help="Aparecem como sugestão no campo &quot;Veio falar com&quot;." />
          <Select label="Nome fica na tela por" value={String(c.showSec)} onChange={(e) => set({ showSec: Number(e.target.value) })} options={[60, 120, 300].map((n) => ({ value: String(n), label: n >= 120 ? `${n / 60} minutos` : '1 minuto' }))} />
        </>
      );
    case 'queue':
      return (
        <>
          <Toggle label="Senha pelo celular (fila virtual)" help="A TV mostra um QR: a pessoa tira a senha no celular, acompanha quantas faltam e é avisada no WhatsApp quando estiver chegando e quando chamar." checked={!!c.virtual} onChange={(virtual) => set({ virtual })} />
        </>
      );
    case 'photowall':
      return <PhotoAs c={c} set={set} field="frameMediaId" label="Moldura da marca (opcional)" help="PNG com o meio transparente (ex.: 1080×1350). A foto de quem mandar entra dentro da moldura, e a pessoa pode baixar a foto pronta para postar." />;
    case 'coupon':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <Input label="Oferta" value={c.offer} maxLength={100} onChange={(e) => set({ offer: e.target.value })} placeholder="Ex.: 10% OFF no bolo de rolo" />
          <Input label="Regras (opcional)" value={c.terms} maxLength={300} onChange={(e) => set({ terms: e.target.value })} placeholder="Ex.: Válido de segunda a sexta. Não cumulativo." />
          <div className="vx-form-row">
            <Select label="Cupom vale por" value={String(c.validDays)} onChange={(e) => set({ validDays: Number(e.target.value) })} options={[1, 3, 7, 15, 30, 60].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'dia' : 'dias'}` }))} />
            <Select label="Cupons por pessoa" value={String(c.perDevice)} onChange={(e) => set({ perDevice: Number(e.target.value) })} options={[1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))} />
            <Input label="Limite total (0 = sem limite)" type="number" min="0" value={c.maxTotal} onChange={(e) => set({ maxTotal: Number(e.target.value) })} />
          </div>
          <PhotoField c={c} set={set} label="Foto de fundo (opcional)" />
          <Toggle label="Promoção aberta" checked={c.open !== false} onChange={(open) => set({ open })} />
        </>
      );
    case 'reviews':
      return (
        <>
          <Input label="Título" value={c.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          <PlaceSearch c={c} set={set} />
          <div className="vx-form-row">
            <Select label="Mostrar avaliações a partir de" value={String(c.minStars)} onChange={(e) => set({ minStars: Number(e.target.value) })} options={[3, 4, 5].map((n) => ({ value: String(n), label: `${n} estrelas` }))} />
            <Select label="Trocar a cada" value={String(c.everySec)} onChange={(e) => set({ everySec: Number(e.target.value) })} options={[8, 10, 15, 20].map((n) => ({ value: String(n), label: `${n} segundos` }))} />
          </div>
          <p className="vx-help">O Google mostra as 5 avaliações mais relevantes. O nome de quem avaliou aparece abreviado. Precisa da chave GOOGLE_PLACES_KEY no servidor.</p>
        </>
      );
    case 'kiosk': {
      const secs = parseKiosk(c.sections);
      return (
        <>
          <div className="vx-form-row">
            <Input label="Título" value={c.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} />
            <Select label="Volta ao início depois de" value={String(c.idleSec)} onChange={(e) => set({ idleSec: Number(e.target.value) })} options={[30, 60, 120, 300].map((n) => ({ value: String(n), label: n >= 120 ? `${n / 60} minutos` : `${n} segundos` }))} />
          </div>
          <Input label="Frase de boas-vindas" value={c.welcome} maxLength={100} onChange={(e) => set({ welcome: e.target.value })} />
          <Area label="Catálogo" value={c.sections} onChange={(sections) => set({ sections })} rows={10} max={8000}
            placeholder={'# Pães\nPão francês | R$ 14,90/kg | Sai quentinho a cada hora\nPão de queijo | R$ 3,50\n# Bolos\nBolo de rolo | R$ 45,00 | Goiaba'}
            help={`"# Seção" abre uma seção; cada item: nome | preço | descrição. ${secs.length ? `${secs.length} seção(ões), ${secs.reduce((a, x) => a + x.items.length, 0)} itens.` : ''}`} />
          <PhotoField c={c} set={set} label="Mapa da loja (opcional)" help="Uma imagem com a planta da loja ou do shopping." />
          <Input label="Texto de ajuda (rodapé)" value={c.callText} maxLength={100} onChange={(e) => set({ callText: e.target.value })} />
          <p className="vx-help">Para TV ou totem com tela de toque. Enquanto alguém mexe, a tela fica neste app; sem toque, segue a playlist.</p>
        </>
      );
    }
    case 'pulse':
      return (
        <>
          <Input label="Pergunta" value={c.question} maxLength={120} onChange={(e) => set({ question: e.target.value })} />
          <Input label="Agradecimento" value={c.thanks} maxLength={80} onChange={(e) => set({ thanks: e.target.value })} />
          <Toggle label="Mostrar o resultado de hoje na TV" checked={c.showToday !== false} onChange={(showToday) => set({ showToday })} />
        </>
      );
    default:
      return null;
  }
}

export function validateLiveApp(kind, c) {
  if (kind === 'wheel' && parsePrizes(c.prizes).filter((p) => p.weight > 0).length < 2) return 'Escreva pelo menos 2 prêmios com chance maior que zero.';
  if (kind === 'goal' && !(Number(c.target) > 0)) return 'Escreva a meta.';
  if (kind === 'goal' && c.source === 'sheet' && (!sheetCsvUrl(c.sheetUrl) || !cellRef(c.cell))) return 'Cole o link da planilha publicada e a célula (ex.: B2).';
  if (kind === 'bus' && !parseBusLines(c.list).length) return 'Escreva pelo menos uma linha com horários.';
  if (kind === 'flights' && !/^[A-Z]{3}$/.test(c.airport || '')) return 'Escreva o código do aeroporto (3 letras, ex.: REC).';
  if (kind === 'church' && !parseVerses(c.verses).length && !String(c.notices || '').trim() && !c.pixKey) return 'Escreva versículos, avisos ou a chave Pix.';
  if (kind === 'canteen' && !Object.keys(parseCanteen(c.list)).length) return 'Escreva o cardápio de pelo menos um dia (ex.: seg: Arroz, feijão).';
  if (kind === 'coupon' && String(c.offer || '').trim().length < 3) return 'Escreva a oferta do cupom.';
  if (kind === 'reviews' && !c.placeId) return 'Procure e escolha a sua empresa no Google.';
  if (kind === 'kiosk' && !parseKiosk(c.sections).length) return 'Escreva o catálogo: pelo menos um item.';
  if (kind === 'pulse' && String(c.question || '').trim().length < 5) return 'Escreva a pergunta.';
  return null;
}
