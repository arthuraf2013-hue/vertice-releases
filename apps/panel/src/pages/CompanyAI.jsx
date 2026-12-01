import { useState } from 'react';
import {
  AGENT_GROUPS, AGENT_PERSONA, AGENT_TOOLS, normalizeAgentSettings, normalizeHealthSettings, HEALTH_KINDS, ROLE_LABEL, formatDateTime, phoneLabel,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { Card, Button, Toggle, Input, Select, Table, Modal, EmptyState, Loading, IconButton, useToast, useConfirm } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { VeraAvatar } from '../ui/Assistant.jsx';
import { AiKeyCard } from '../ui/AiKeyCard.jsx';

const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomSecret = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Endereço do MCP: o mesmo domínio do servidor de mídias (o Caddy repassa /v1/mcp para o serviço). */
const mcpBase = () => (api.mediaServerUrl ? `${api.mediaServerUrl.replace(/\/$/, '')}/v1/mcp` : '');

/**
 * Empresa › Assistente de IA: liga a Vera, escolhe o que ela pode fazer (matriz de permissões por
 * grupo de ações, além do papel de cada pessoa) e libera o uso pelo ChatGPT ou Claude (MCP).
 */
export function AssistantSettings() {
  const { company, companyId, base, can, member, user, role } = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const tokens = useCol(can('admin') ? `${base}/aiTokens` : null, { orderBy: ['createdAt', 'desc'] });
  const [s, setS] = useState(() => normalizeAgentSettings(company.assistant));
  const [busy, setBusy] = useState(false);
  const [newTok, setNewTok] = useState(null); // { name, role }
  const [shown, setShown] = useState(null); // token recém-criado (só aparece uma vez)
  if (!can('admin')) return <EmptyState icon="key" title="Só administradores configuram o assistente" />;

  const save = async (next = s) => {
    setBusy(true);
    try {
      await api.update(base, { assistant: next });
      toast('Assistente salvo.');
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const createToken = async () => {
    const secret = randomSecret();
    const token = `vtx_${companyId}_${secret}`;
    const id = await sha256(token);
    await api.set(`${base}/aiTokens/${id}`, { name: newTok.name.trim().slice(0, 60) || 'ChatGPT', role: newTok.role, prefix: `${secret.slice(0, 6)}…`, createdBy: member?.name || user?.email || '', createdAt: api.NOW });
    setNewTok(null);
    setShown({ token, url: `${mcpBase()}/${token}` });
  };
  const revoke = async (t) => {
    if (!(await confirm({ title: `Revogar "${t.name}"?`, message: 'O ChatGPT ou Claude que usa este acesso para de funcionar na hora.', confirmLabel: 'Revogar', danger: true }))) return;
    await api.remove(`${base}/aiTokens/${t.id}`);
    toast('Acesso revogado.');
  };
  const copy = (txt) => navigator.clipboard?.writeText(txt).then(() => toast('Copiado.'));
  const toolsOf = (g) => AGENT_TOOLS.filter((t) => t.group === g).map((t) => t.title.toLowerCase()).join(', ');

  return (
    <>
      <Card title={`${AGENT_PERSONA.name}, a assistente do Vértice`} icon="sparkles">
        <div className="vx-vera-intro">
          <VeraAvatar size={56} />
          <p>A {AGENT_PERSONA.name} entende pedidos em texto ("quais telas estão fora do ar?", "põe a promoção nas telas do Centro das 11h às 14h") e faz por você. Consultas saem na hora; ações só depois de alguém confirmar no cartão. Ela nunca faz o que o papel da pessoa não permite.</p>
        </div>
        <div className="vx-form">
          <Toggle label={`${AGENT_PERSONA.name} ligada no painel`} help="Mostra o botão Fale com a Vera em todas as páginas, para todos os usuários." checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} />
          <span className="vx-label">O que ela pode fazer (além do papel de cada pessoa)</span>
          <div className="vx-perm-grid">
            <div className="vx-perm-row is-on"><b>Consultas</b><span className="vx-faint">Telas, mídias, unidades e leituras do QR. Sempre ligado.</span><span className="vx-chip">Todos</span></div>
            {Object.entries(AGENT_GROUPS).map(([k, g]) => (
              <label key={k} className={`vx-perm-row ${s.groups[k] ? 'is-on' : ''}`}>
                <b>{g.label}</b>
                <span className="vx-faint">{g.desc} <i>({toolsOf(k)})</i></span>
                <span className="vx-chip">{g.minRole === 'admin' ? `${ROLE_LABEL.admin} ou acima` : `${ROLE_LABEL.editor} ou acima`}</span>
                <input type="checkbox" checked={s.groups[k]} onChange={(e) => setS({ ...s, groups: { ...s.groups, [k]: e.target.checked } })} aria-label={`Permitir ${g.label}`} />
              </label>
            ))}
          </div>
          <div><Button variant="primary" loading={busy} onClick={() => save()}>Salvar</Button></div>
        </div>
      </Card>

      <AiKeyCard scope={companyId} help={`A ${AGENT_PERSONA.name} e os textos com IA usam o Groq (o mais rápido) e o Gemini, do Google, como reserva. Os dois têm camada gratuita. Com chaves só desta empresa, o limite grátis não é dividido com ninguém.`} />

      <VeraWhatsappCard s={s} setS={setS} save={save} />

      <Card title="Usar o Vértice pelo ChatGPT ou pelo Claude" icon="plug" iconTone="neutral">
        <div className="vx-form">
          <Toggle label="Liberar o acesso por MCP" help="Cria um conector: a pessoa adiciona o endereço no ChatGPT (modo desenvolvedor › conectores) ou no Claude (Configurações › Conectores › Adicionar personalizado) e conversa com o Vértice de lá. As ações pedem aprovação antes."
            checked={s.mcp} onChange={(v) => { const next = { ...s, mcp: v }; setS(next); save(next); }} />
          {!mcpBase() && <div className="vx-alert vx-alert-sync"><Icon name="alert" />O MCP precisa do servidor da Vetta configurado (o mesmo das mídias).</div>}
          {s.mcp && mcpBase() && (
            <>
              <div className="vx-row" style={{ justifyContent: 'space-between' }}>
                <span className="vx-label">Acessos criados</span>
                <Button size="sm" icon="plus" onClick={() => setNewTok({ name: 'ChatGPT da gerência', role: role === 'viewer' ? 'viewer' : 'editor' })}>Novo acesso</Button>
              </div>
              {!tokens ? <Loading /> : !tokens.length ? <p className="vx-help">Nenhum acesso ainda. Crie um para cada pessoa ou ferramenta: dá para revogar um sem afetar os outros.</p> : (
                <Table rows={tokens} columns={[
                  { key: 'name', label: 'Nome', render: (t) => <b>{t.name}</b> },
                  { key: 'role', label: 'Pode como', render: (t) => ROLE_LABEL[t.role] },
                  { key: 'prefix', label: 'Token', render: (t) => <code>vtx_…{t.prefix}</code> },
                  { key: 'createdAt', label: 'Criado', render: (t) => <span className="vx-faint">{formatDateTime(t.createdAt)} · {t.createdBy}</span> },
                  { key: 'x', label: '', width: 60, align: 'right', render: (t) => <IconButton icon="trash" label="Revogar" variant="danger" onClick={() => revoke(t)} /> },
                ]} />
              )}
              <p className="vx-help">Trate o endereço como uma senha: quem tiver o link age na sua empresa com a permissão escolhida.</p>
            </>
          )}
        </div>
      </Card>

      <Modal open={!!newTok} onClose={() => setNewTok(null)} title="Novo acesso por MCP" icon="plug" width={480}
        footer={<><Button onClick={() => setNewTok(null)}>Cancelar</Button><Button variant="primary" onClick={createToken}>Criar acesso</Button></>}>
        <div className="vx-form">
          <Input label="Nome" value={newTok?.name || ''} maxLength={60} onChange={(e) => setNewTok({ ...newTok, name: e.target.value })} help="Para saber quem usa (ex.: ChatGPT da Ana, Claude da gerência)." />
          <Select label="Pode agir como" value={newTok?.role || 'viewer'} onChange={(e) => setNewTok({ ...newTok, role: e.target.value })}
            options={['viewer', 'editor', 'admin'].filter((r) => r !== 'admin' || can('admin')).map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
        </div>
      </Modal>
      <Modal open={!!shown} onClose={() => setShown(null)} title="Acesso criado" icon="check" width={560}
        footer={<Button variant="primary" onClick={() => setShown(null)}>Já copiei</Button>}>
        <div className="vx-form">
          <p>Copie agora: por segurança, o endereço não aparece de novo.</p>
          <label className="vx-field"><span className="vx-label">Endereço do conector (MCP)</span>
            <div className="vx-row vx-row-tight"><input className="vx-input" readOnly value={shown?.url || ''} onFocus={(e) => e.target.select()} /><Button icon="copy" onClick={() => copy(shown.url)}>Copiar</Button></div>
          </label>
          <p className="vx-help">Ferramentas que pedem token à parte: use {mcpBase()} com o cabeçalho Authorization: Bearer {shown?.token?.slice(0, 18)}…</p>
          <Button size="sm" variant="ghost" icon="copy" onClick={() => copy(shown.token)}>Copiar só o token</Button>
        </div>
      </Modal>
      {confirmDialog}
    </>
  );
}

/** Empresa › Alertas: tela parada (tela preta, imagem parada, outro app por cima). */
export function HealthAlertSettings() {
  const { company, base } = useSession();
  const toast = useToast();
  const [h, setH] = useState(() => normalizeHealthSettings(company.alerts?.health));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.update(base, { 'alerts.health': h });
      toast('Alerta de tela parada salvo.');
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const mins = [2, 3, 5, 10, 15, 30].map((m) => ({ value: String(m), label: `depois de ${m} min` }));
  return (
    <Card title="Alerta de tela parada" icon="bell" iconTone="neutral">
      <div className="vx-form">
        <p className="vx-help">A TV confere sozinha se está mostrando o que devia. O aviso vai pelos mesmos e-mails e WhatsApp acima e aparece no sino do painel, só no horário de funcionamento.</p>
        <Toggle label="Avisar quando a tela parar" checked={h.enabled} onChange={(v) => setH({ ...h, enabled: v })} />
        {h.enabled && (
          <>
            <div className="vx-form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              {Object.entries(HEALTH_KINDS).map(([k, x]) => (
                <Select key={k} label={x.label} value={String(h[k])} onChange={(e) => setH({ ...h, [k]: Number(e.target.value) })} options={mins} />
              ))}
            </div>
            <Select label="Não repetir o mesmo aviso antes de" value={String(h.repeatHours)} onChange={(e) => setH({ ...h, repeatHours: Number(e.target.value) })}
              options={[1, 3, 6, 12, 24].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'hora' : 'horas'}` }))} />
          </>
        )}
        <div><Button variant="primary" loading={busy} onClick={save}>Salvar</Button></div>
        <p className="vx-help">Funciona em telas Android, Windows e TV box com o player 0.3.9 ou mais novo. No Android a foto da tela não pega vídeo: para vídeos, a TV confere se o tempo do vídeo anda.</p>
      </div>
    </Card>
  );
}

/** Empresa › Assistente de IA: a Vera no WhatsApp (quem pode falar com ela e se recebe mídias). */
function VeraWhatsappCard({ s, setS, save }) {
  const { base, settings } = useSession();
  const members = useCol(`${base}/members`);
  const number = settings?.veraWhatsApp || '';
  const set = (patch) => { const next = { ...s, whatsapp: { ...s.whatsapp, ...patch } }; setS(next); save(next); };
  const linked = (members || []).filter((m) => m.whatsapp?.phone);
  return (
    <Card title={`${AGENT_PERSONA.name} no WhatsApp`} icon="message">
      <div className="vx-form">
        <p className="vx-help" style={{ marginTop: 0 }}>
          A equipe conversa com a {AGENT_PERSONA.name} pelo WhatsApp: manda foto ou vídeo ("põe nas telas do salão"), pergunta o que está no ar e pede mudanças.
          Ela usa o papel de cada pessoa no painel e confirma as ações antes ("responda 1 para confirmar").
        </p>
        {!number && <div className="vx-alert vx-alert-sync"><Icon name="alert" />O número da {AGENT_PERSONA.name} ainda não foi cadastrado pela Vetta. Pode ligar aqui; ela começa a responder assim que o número estiver pronto.</div>}
        <Toggle label={`${AGENT_PERSONA.name} no WhatsApp ligada`} help="Cada pessoa liga o próprio número em Meu perfil (no seu nome, no canto de cima). Desligado, ela não responde ninguém desta empresa."
          checked={s.whatsapp.enabled} onChange={(v) => set({ enabled: v })} />
        {s.whatsapp.enabled && (
          <Toggle label="Receber fotos e vídeos" help={`O que chegar vai para Conteúdo › Mídias com um nome claro, e a ${AGENT_PERSONA.name} pergunta onde passa. Só para editores e administradores, e só com a permissão Conteúdo ligada acima.`}
            checked={s.whatsapp.media} onChange={(v) => set({ media: v })} />
        )}
        {number && <p className="vx-help">Número da {AGENT_PERSONA.name}: <b>{phoneLabel(number)}</b></p>}
        {s.whatsapp.enabled && (
          <>
            <span className="vx-label">Quem já ligou o WhatsApp</span>
            {!members ? <Loading /> : !linked.length ? <p className="vx-help">Ninguém ainda. Peça para a equipe abrir Meu perfil › {AGENT_PERSONA.name} no WhatsApp.</p> : (
              <Table rows={linked} columns={[
                { key: 'name', label: 'Pessoa', render: (m) => <b>{m.name || m.email || m.id}</b> },
                { key: 'role', label: 'Papel', render: (m) => ROLE_LABEL[m.role] || m.role },
                { key: 'phone', label: 'WhatsApp', render: (m) => phoneLabel(m.whatsapp.phone) },
                { key: 'on', label: '', align: 'right', render: (m) => (m.whatsapp.enabled === false ? <span className="vx-faint">pausado pela pessoa</span> : <span className="vx-chip">ligado</span>) },
              ]} />
            )}
          </>
        )}
      </div>
    </Card>
  );
}
