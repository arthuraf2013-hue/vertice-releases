// Meu perfil: dados da conta e a Vera no WhatsApp (ligar o próprio número com um código).
import { useEffect, useState } from 'react';
import {
  AGENT_PERSONA, ROLE_LABEL, normalizeAgentSettings, phoneLabel, waLink, newLinkCode, linkCodeText, LINK_CODE_MINUTES,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { api } from '../data/api.js';
import { Modal, Button, Toggle, useToast } from './kit.jsx';
import { Icon } from './Icon.jsx';
import { VeraAvatar } from './Assistant.jsx';

export function MyProfile({ onClose }) {
  const { user, member, company, companyId, base, role, settings } = useSession();
  const toast = useToast();
  const wa = member?.whatsapp || null;
  const companyOn = normalizeAgentSettings(company?.assistant).whatsapp.enabled;
  const number = settings?.veraWhatsApp || '';
  const [code, setCode] = useState(null); // { code, until }
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!code) return undefined;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((code.until - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [code]);
  // O servidor grava o número quando recebe o código: o perfil atualiza sozinho.
  useEffect(() => { if (code && wa?.phone) { setCode(null); toast('WhatsApp ligado.'); } }, [wa?.phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const makeCode = async () => {
    setBusy(true);
    try {
      for (let i = 0; i < 3; i++) {
        const c = newLinkCode();
        const until = Date.now() + LINK_CODE_MINUTES * 60_000;
        try {
          await api.set(`veraLinkCodes/${c}`, { uid: user.uid, cid: companyId, name: member?.name || user.email || '', createdAt: api.NOW, expiresAt: new Date(until) });
          setCode({ code: c, until });
          setLeft(LINK_CODE_MINUTES * 60);
          return;
        } catch (e) { if (i === 2) throw e; }
      }
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };
  const toggle = async (enabled) => {
    try { await api.update(`${base}/members/${user.uid}`, { whatsapp: { ...wa, enabled } }); toast(enabled ? 'Vera no WhatsApp ligada.' : 'Vera no WhatsApp desligada para você.'); } catch (e) { toast(e.message, 'offline'); }
  };
  const msg = code ? linkCodeText(code.code) : '';

  return (
    <Modal open onClose={onClose} title="Meu perfil" icon="user" width={560}>
      <div className="vx-form">
        <div className="vx-profile-head">
          <span className="vx-avatar">{(member?.name || user.email || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
          <div className="vx-two"><b>{member?.name || user.email}</b><span className="vx-faint">{user.email} · {ROLE_LABEL[role] || role} em {company?.name}</span></div>
        </div>

        <section className="vx-wa-box">
          <div className="vx-wa-title"><VeraAvatar size={36} /><div><b>{AGENT_PERSONA.name} no WhatsApp</b><span className="vx-faint">Peça em texto e mande fotos e vídeos para as telas pelo WhatsApp.</span></div></div>
          {!companyOn ? (
            <p className="vx-help">Está desligada na {company?.name}. Um administrador liga em Empresa › Assistente de IA.</p>
          ) : wa?.phone ? (
            <>
              <p className="vx-wa-linked"><Icon name="check" />Ligado ao número <b>{phoneLabel(wa.phone)}</b>{number ? <> · fale com a {AGENT_PERSONA.name} em <a href={waLink(number)} target="_blank" rel="noreferrer">{phoneLabel(number)}</a></> : null}</p>
              <Toggle label={`Conversar com a ${AGENT_PERSONA.name} por aqui`} help="Desligado, ela não responde o seu número. Dá para ligar de novo quando quiser." checked={wa.enabled !== false} onChange={toggle} />
              <Button size="sm" variant="ghost" icon="sync" loading={busy} onClick={makeCode}>Trocar de número</Button>
            </>
          ) : !number ? (
            <p className="vx-help">A Vetta ainda está preparando o número da {AGENT_PERSONA.name}. Volte aqui em breve.</p>
          ) : code ? (
            <div className="vx-wa-code">
              <p>Do seu WhatsApp, mande esta mensagem para a {AGENT_PERSONA.name} ({phoneLabel(number)}):</p>
              <div className="vx-wa-code-box"><code>{msg}</code></div>
              <div className="vx-row vx-row-tight">
                <a className="vx-btn vx-btn-primary" href={waLink(number, msg)} target="_blank" rel="noreferrer"><Icon name="message" />Abrir o WhatsApp com a mensagem</a>
                <Button icon="copy" onClick={() => navigator.clipboard?.writeText(msg).then(() => toast('Copiado.'))}>Copiar</Button>
              </div>
              <p className="vx-help">{left > 0 ? `Vale por ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}. Quando ela responder, esta tela confirma sozinha.` : 'O código venceu. Gere outro.'}</p>
              {left === 0 && <Button size="sm" onClick={makeCode} loading={busy}>Gerar outro código</Button>}
            </div>
          ) : (
            <>
              <p className="vx-help">O número é confirmado pelo próprio WhatsApp: você manda um código e pronto. A {AGENT_PERSONA.name} responde com as mesmas permissões que você tem no painel e confirma antes de mudar qualquer coisa.</p>
              <div><Button variant="primary" icon="message" loading={busy} onClick={makeCode}>Ligar meu WhatsApp</Button></div>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
