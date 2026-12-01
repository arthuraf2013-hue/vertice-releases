// Chave da IA criada dentro do painel, como no GerenciaAI: abre o Google AI Studio, a pessoa cria a
// chave grátis, cola aqui e o servidor testa antes de guardar. A chave fica só no servidor do Vértice.
import { useEffect, useState } from 'react';
import { api } from '../data/api.js';
import { Card, Button, Input, Loading, useToast, useConfirm } from './kit.jsx';
import { Icon } from './Icon.jsx';

const STUDIO = 'https://aistudio.google.com/apikey';
const SOURCE = {
  empresa: 'Usando a chave desta empresa',
  vetta: 'Usando a chave da Vetta',
  servidor: 'Usando a chave do servidor',
};

/** scope = id da empresa, ou "_vetta" para a chave geral (console). */
export function AiKeyCard({ scope, title = 'Chave da IA (Groq ou Gemini, grátis)', canEdit = true, help }) {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [st, setSt] = useState(null);
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const own = scope === '_vetta' ? st?.source === 'vetta' : st?.source === 'empresa';

  const load = () => api.aiKey(scope).then((x) => { setSt(x); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.aiKey(scope, 'PUT', { key: key.trim(), model: model.trim() });
      toast(`Chave testada e salva (final ${r.last4}). A Vera já usa.`);
      setKey(''); setOpen(false); load();
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Apagar a chave?', message: scope === '_vetta' ? 'As empresas sem chave própria ficam sem IA, a não ser que o servidor tenha uma.' : 'A empresa volta a usar a chave da Vetta, se houver.', confirmLabel: 'Apagar', danger: true }))) return;
    try { await api.aiKey(scope, 'DELETE'); toast('Chave apagada.'); load(); } catch (e) { toast(e.message, 'offline'); }
  };

  return (
    <Card title={title} icon="key">
      <div className="vx-form">
        {help && <p className="vx-help" style={{ marginTop: 0 }}>{help}</p>}
        {err ? <div className="vx-alert vx-alert-sync"><Icon name="alert" />{err}</div> : !st ? <Loading /> : (
          <div className={`vx-aikey-status ${st.source ? 'is-on' : ''}`}>
            <Icon name={st.source ? 'check' : 'alert'} />
            <div>
              <b>{st.source ? SOURCE[st.source] : 'Sem chave: a Vera e os textos com IA estão desligados'}</b>
              <span className="vx-faint">
                {st.source && st.last4 ? `${st.provider === 'groq' ? 'Groq' : 'Gemini'}, chave terminada em ${st.last4}${st.model ? `, modelo ${st.model}` : ''}.` : ''}
                {st.source === 'vetta' && scope !== '_vetta' ? ' Para não dividir o limite gratuito com outras empresas, crie uma chave só desta empresa.' : ''}
              </span>
            </div>
            {canEdit && own && <Button size="sm" variant="ghost" icon="trash" onClick={remove}>Apagar</Button>}
          </div>
        )}
        {canEdit && !err && (open ? (
          <div className="vx-aikey-steps">
            <div className="vx-aikey-step">
              <span className="vx-aikey-n">1</span>
              <div>
                <b>Crie a chave no Google</b>
                <p className="vx-help">Abre o AI Studio, a página oficial do Google. Entre com uma conta Google, clique em <b>Create API key</b> e copie a chave (começa com AIza). É grátis e não pede cartão.</p>
                <p className="vx-help"><b>Mais rápido:</b> crie também uma chave grátis no <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console do Groq</a> (começa com gsk_) e guarde aqui. A Vera passa a responder bem mais depressa e usa a do Gemini como reserva quando o limite do Groq acabar.</p>
                <a className="vx-btn vx-btn-sm" href={STUDIO} target="_blank" rel="noreferrer"><Icon name="globe" />Abrir o Google AI Studio</a>
              </div>
            </div>
            <div className="vx-aikey-step">
              <span className="vx-aikey-n">2</span>
              <div>
                <b>Cole aqui</b>
                <div className="vx-form-row" style={{ gridTemplateColumns: '2fr 1fr' }}>
                  <Input label="Chave da IA (Groq ou Gemini)" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="gsk_… (Groq) ou AIza… (Gemini)" />
                  <Input label="Modelo (opcional)" value={model} onChange={(e) => setModel(e.target.value)} placeholder="gemini-flash-latest" />
                </div>
              </div>
            </div>
            <div className="vx-row vx-row-tight">
              <Button variant="primary" icon="check" loading={busy} disabled={key.trim().length < 30} onClick={save}>Testar e salvar</Button>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            </div>
            <p className="vx-help">A chave é testada antes de salvar e fica guardada só no servidor do Vértice: não aparece no painel nem vai para o banco de dados. Na camada gratuita o Google pode usar os textos enviados para melhorar os modelos.</p>
          </div>
        ) : (
          <div><Button icon="key" onClick={() => setOpen(true)}>{own ? 'Trocar a chave' : 'Criar e colocar a chave'}</Button></div>
        ))}
      </div>
      {confirmDialog}
    </Card>
  );
}
