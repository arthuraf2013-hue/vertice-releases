// Música licenciada (Soundtrack): ligar a conta (o token fica no servidor do Vértice), ver o que
// está tocando e controlar cada zona de som. A música toca no player da Soundtrack, no local; o
// Spotify e outros serviços pessoais não podem tocar em estabelecimento comercial.
import { useEffect, useState } from 'react';
import { api } from '../data/api.js';
import { Card, Button, Input, Loading, Select, useToast, useConfirm, Chip } from './kit.jsx';
import { Icon } from './Icon.jsx';

const SITE = 'https://www.soundtrack.io/';

/** Estado da conta (null = carregando). Recarrega com `reload`. */
export function useSoundtrack(companyId) {
  const [st, setSt] = useState(null);
  const [err, setErr] = useState('');
  const reload = () => api.soundtrack(companyId).then((x) => { setSt(x); setErr(''); }).catch((e) => { setErr(e.message); setSt({ connected: false, zones: [] }); });
  useEffect(() => { if (companyId) reload(); }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  return { st, err, reload };
}

export function SoundtrackCard({ companyId, canEdit }) {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const { st, err, reload } = useSoundtrack(companyId);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      const r = await api.soundtrack(companyId, 'PUT', { token: token.trim() });
      toast(`Soundtrack ligada: ${r.zones.length} ${r.zones.length === 1 ? 'zona de som' : 'zonas de som'}. Escolha a zona em Telas › (tela) › Som ambiente.`);
      setToken('');
      reload();
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const off = async () => {
    if (!(await confirm({ title: 'Desligar a Soundtrack?', message: 'O painel e as TVs deixam de mostrar o que está tocando. A música continua no player da Soundtrack.', confirmLabel: 'Desligar', danger: true }))) return;
    try { await api.soundtrack(companyId, 'DELETE'); toast('Soundtrack desligada.'); reload(); } catch (e) { toast(e.message, 'offline'); }
  };
  return (
    <Card title="Música licenciada (Soundtrack)" icon="music">
      <div className="vx-form">
        <p className="vx-help" style={{ marginTop: 0 }}>
          Spotify, YouTube e outros serviços pessoais não podem tocar em lojas, bares e restaurantes. A Soundtrack é música ambiente feita para empresas, com as licenças de execução pública.
          Ligando aqui, o Vértice mostra o que está tocando nas TVs e você toca, pausa, pula e ajusta o volume pelo painel. Confirme com o fornecedor o que já está incluso e o que fica com o ECAD.
        </p>
        {!st ? <Loading /> : st.connected ? (
          <div className="vx-aikey-status is-on">
            <Icon name="check" />
            <div>
              <b>Conta ligada (token terminado em {st.last4})</b>
              <span className="vx-faint">{st.zones.length ? `Zonas de som: ${st.zones.map((z) => `${z.name}${z.location ? ` (${z.location})` : ''}`).join(', ')}.` : 'Nenhuma zona de som na conta ainda.'}</span>
            </div>
            {canEdit && <Button size="sm" variant="ghost" icon="trash" onClick={off}>Desligar</Button>}
          </div>
        ) : (
          <>
            {err && <div className="vx-alert vx-alert-sync"><Icon name="alert" />{err}</div>}
            <ol className="vx-steps">
              <li>Assine a Soundtrack para a sua empresa (<a href={SITE} target="_blank" rel="noreferrer">soundtrack.io</a>) e instale o player dela no local (app ou aparelho).</li>
              <li>No suporte da Soundtrack, peça um <b>token de API</b> (é grátis para quem assina).</li>
              <li>Cole o token abaixo. O Vértice testa antes de guardar, e ele fica só no servidor.</li>
            </ol>
            {canEdit ? (
              <div className="vx-row">
                <Input label="Token de API da Soundtrack" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Cole o token aqui" />
                <Button variant="primary" icon="link" loading={busy} disabled={token.trim().length < 20} onClick={connect} className="vx-self-end">Ligar</Button>
              </div>
            ) : <p className="vx-help">Só administradores ligam a conta.</p>}
          </>
        )}
      </div>
      {confirmDialog}
    </Card>
  );
}

/** Escolha da zona de som da tela (no Som ambiente). */
export function SoundtrackZonePick({ companyId, value, onChange, disabled }) {
  const { st } = useSoundtrack(companyId);
  if (!st?.connected) return null;
  return (
    <Select label="Música licenciada (Soundtrack)" value={value || ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}
      help="A zona de som que toca no ambiente desta TV. O painel controla e o app Tocando agora mostra a música."
      options={[{ value: '', label: 'Nenhuma' }, ...st.zones.map((z) => ({ value: z.id, label: `${z.name}${z.location ? ` · ${z.location}` : ''}${z.paired ? '' : ' (player desligado)'}` }))]} />
  );
}

/** Tocando agora + tocar, pausar, pular e volume de uma zona. */
export function SoundtrackControls({ companyId, zone, canEdit }) {
  const toast = useToast();
  const [now, setNow] = useState(undefined);
  const [vol, setVol] = useState(8);
  const [busy, setBusy] = useState('');
  const load = () => api.soundtrackNow(companyId, zone).then((r) => setNow(r.now || null)).catch(() => setNow(null));
  useEffect(() => {
    if (!zone) return undefined;
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [companyId, zone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!zone) return null;
  const act = async (action, extra = {}) => {
    setBusy(action);
    try {
      await api.soundtrack(companyId, 'POST', { action, zone, ...extra });
      if (action !== 'volume') setTimeout(load, 1500);
      toast({ play: 'Tocando.', pause: 'Pausado.', skip: 'Próxima música.', volume: `Volume ${extra.volume} de 16.` }[action]);
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(''); }
  };
  return (
    <div className="vx-st-now">
      <div className="vx-st-art">{now?.image ? <img src={now.image} alt="" /> : <Icon name="music" />}</div>
      <div className="vx-st-text">
        <Chip tone={now ? 'online' : undefined}>{now === undefined ? 'Carregando…' : now ? 'Tocando agora' : 'Parado'}</Chip>
        <b>{now?.title || '—'}</b>
        <span className="vx-faint">{now?.artist || ''}</span>
      </div>
      {canEdit && (
        <div className="vx-st-ctl">
          <Button size="sm" icon="play" loading={busy === 'play'} onClick={() => act('play')}>Tocar</Button>
          <Button size="sm" loading={busy === 'pause'} onClick={() => act('pause')}>Pausar</Button>
          <Button size="sm" icon="arrowRight" loading={busy === 'skip'} onClick={() => act('skip')}>Pular</Button>
          <label className="vx-st-vol"><Icon name="volume" /><input type="range" min={0} max={16} value={vol} onChange={(e) => setVol(Number(e.target.value))} onMouseUp={() => act('volume', { volume: vol })} onTouchEnd={() => act('volume', { volume: vol })} onKeyUp={() => act('volume', { volume: vol })} aria-label="Volume" /></label>
        </div>
      )}
    </div>
  );
}
