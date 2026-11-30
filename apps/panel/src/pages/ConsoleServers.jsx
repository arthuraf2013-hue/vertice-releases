import { useState } from 'react';
import { timeAgo, formatDateTime, compareVersions } from '@vertice/shared';
import { useCol, useDoc, useNow } from '../data/hooks.js';
import { api } from '../data/api.js';
import { Card, Table, Button, StatusBadge, Loading, EmptyState, Toggle, Input, MetricCard, Segmented, useToast } from '../ui/kit.jsx';

const STATUS = { ok: ['online', 'Em dia'], falhou: ['offline', 'Última atualização falhou'], atualizando: ['sync', 'Atualizando'] };

/**
 * Console da Vetta › Servidores: cada instalação (VPS Linux ou Windows Server) com o agente de
 * atualização se apresenta a cada 5 minutos. Daqui dá para pedir "Atualizar agora" e mudar as regras
 * de atualização de todos (janela, pausa, versão fixa). Instalar e mandar chaves: Vértice Servidor (.exe).
 */
export function ConsoleServers() {
  const toast = useToast();
  const now = useNow();
  const servers = useCol('platformServers');
  const central = useDoc('platformConfig/servers');
  const [f, setF] = useState(null);
  if (!servers || central === undefined) return <Loading />;
  const c = f || { autoUpdate: central?.autoUpdate !== false && !central?.pauseUpdates, when: central?.window?.start ? 'janela' : 'sempre', start: central?.window?.start || '02:00', end: central?.window?.end || '05:00', pin: central?.pin || '' };
  const latest = servers.map((s) => s.available).filter(Boolean).sort((a, b) => compareVersions(b, a))[0];
  const cmd = async (s, type, label) => {
    await api.update(`platformServers/${s.id}`, { command: { id: `c${Date.now().toString(36)}`, type, at: Date.now(), by: 'console' } });
    toast(`${label}: pedido enviado para ${s.name}.`);
  };
  const save = async () => {
    await api.set('platformConfig/servers', { autoUpdate: c.autoUpdate, pauseUpdates: !c.autoUpdate, window: c.when === 'janela' ? { start: c.start, end: c.end } : null, pin: c.pin.trim(), updatedAt: api.NOW }, true);
    setF(null);
    toast('Regras transmitidas para todos os servidores.');
  };
  const late = (s) => now - (s.lastSeen || 0) > 15 * 60_000;
  return (
    <>
      <div className="vx-grid-4">
        <MetricCard icon="monitor" label="Instalações" value={servers.length} />
        <MetricCard icon="pulse" label="Respondendo" value={servers.filter((s) => !late(s)).length} total={servers.length} />
        <MetricCard icon="download" label="Versão publicada" value={latest || '—'} />
        <MetricCard icon="sync" label="Para atualizar" value={servers.filter((s) => latest && compareVersions(latest, s.version) > 0).length} dot="warn" />
      </div>
      <Card title="Servidores" icon="monitor" pad={false}>
        {!servers.length ? <EmptyState icon="monitor" title="Nenhum servidor reportou ainda">Instale com o Vértice Servidor (.exe) com o agente ligado.</EmptyState> : (
          <Table rows={servers} columns={[
            { key: 'name', label: 'Servidor', render: (s) => <div><b>{s.name}</b><div className="vx-faint">{s.domain} · {s.platform === 'windows' ? 'Windows Server' : 'Linux'}{s.freeDiskGB != null ? ` · ${s.freeDiskGB} GB livres` : ''}</div></div> },
            { key: 'version', label: 'Versão', render: (s) => <span><b>{s.version}</b>{latest && compareVersions(latest, s.version) > 0 ? <span className="vx-faint"> → {latest}</span> : null}</span> },
            { key: 'status', label: 'Situação', render: (s) => <div><StatusBadge status={late(s) ? 'offline' : (STATUS[s.status] || STATUS.ok)[0]}>{late(s) ? 'Sem contato' : (STATUS[s.status] || STATUS.ok)[1]}</StatusBadge><div className="vx-faint">{s.reason}</div></div> },
            { key: 'health', label: 'Saúde', render: (s) => <span className="vx-faint">Mídias {s.health?.midias ? '✓' : '✕'} · HTTPS {s.health?.https ? '✓' : '✕'}</span> },
            { key: 'seen', label: 'Contato', render: (s) => <span title={formatDateTime(s.lastSeen)}>{timeAgo(s.lastSeen, now)}</span> },
            { key: 'a', label: '', align: 'right', render: (s) => <span className="vx-row vx-row-tight"><Button size="sm" onClick={() => cmd(s, 'update', 'Atualizar agora')}>Atualizar agora</Button><Button size="sm" variant="ghost" onClick={() => cmd(s, 'restart', 'Reiniciar')}>Reiniciar</Button></span> },
          ]} />
        )}
      </Card>
      <Card title="Regras de atualização (vale para todos)" icon="calendar" iconTone="neutral">
        <div className="vx-form">
          <Toggle label="Atualizar sozinho quando sair versão nova" help="Desligado: só com Atualizar agora ou pelo Vértice Servidor." checked={c.autoUpdate} onChange={(v) => setF({ ...c, autoUpdate: v })} />
          {c.autoUpdate && (
            <Segmented label="Quando" value={c.when} onChange={(v) => setF({ ...c, when: v })} options={[{ value: 'sempre', label: 'Assim que sair (até 10 min)' }, { value: 'janela', label: 'Só num horário' }]} />
          )}
          <div className="vx-form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            {c.autoUpdate && c.when === 'janela' && <Input label="Das" type="time" value={c.start} onChange={(e) => setF({ ...c, start: e.target.value })} />}
            {c.autoUpdate && c.when === 'janela' && <Input label="até as" type="time" value={c.end} onChange={(e) => setF({ ...c, end: e.target.value })} />}
            <Input label="Segurar todos na versão" help="Vazio = sempre a mais nova." value={c.pin} placeholder={latest || ''} onChange={(e) => setF({ ...c, pin: e.target.value })} />
          </div>
          <div><Button variant="primary" disabled={!f} onClick={save}>Transmitir regras</Button></div>
          <p className="vx-help">Chaves e senhas (Gemini, SMTP, Asaas, WhatsApp) não passam pelo banco: vão do Vértice Servidor (.exe) direto para cada servidor, por SSH.</p>
        </div>
      </Card>
    </>
  );
}
