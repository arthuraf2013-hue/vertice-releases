import { useMemo, useState } from 'react';
import { blocksForScreens, applyMediaBlocks, mediaScreens, chosenScreens } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { rebuildManifests } from '../data/manifests.js';
import { Modal, Button, Loading, useToast } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Targets } from '../ui/Targets.jsx';
import { useTour } from '../ui/Tour.jsx';

/**
 * "Onde passa": o caminho da mídia até a TV numa tela só. Escolha as telas (direto, por grupo ou
 * por unidade; o grupo é opcional) e marque em quais blocos a mídia entra. Mostra quais blocos
 * chegam nessas telas pelas grades publicadas e avisa quando falta grade ou bloco.
 */
export function MediaWhere({ mediaIds, onClose, title }) {
  const { base, companyId } = useSession();
  const toast = useToast();
  const tour = useTour();
  const screens = useCol(`${base}/screens`, { orderBy: ['code', 'asc'] });
  const groups = useCol(`${base}/groups`);
  const units = useCol(`${base}/units`);
  const schedules = useCol(`${base}/schedules`);
  const playlists = useCol(`${base}/playlists`);
  const ready = screens && groups && units && schedules && playlists;

  // Começa nas telas onde a mídia já passa; mídia nova começa em todas (se houver uma tela só) ou vazia.
  const [target, setTarget] = useState(null);
  const [checked, setChecked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showOthers, setShowOthers] = useState(false);

  const t = useMemo(() => {
    if (target || !ready) return target;
    const where = mediaScreens(mediaIds[0], { screens, schedules, playlists });
    return where.length ? { allScreens: where.length === screens.length, screenIds: where.map((s) => s.id), groupIds: [], unitIds: [] }
      : { allScreens: screens.length <= 1, screenIds: [], groupIds: [], unitIds: [] };
  }, [target, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = useMemo(() => {
    if (checked || !ready) return checked;
    return new Set(playlists.filter((p) => mediaIds.every((mid) => (p.items || []).some((i) => i.mediaId === mid))).map((p) => p.id));
  }, [checked, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const info = useMemo(() => (ready && t ? blocksForScreens(t, { screens, schedules, playlists }) : null), [ready, t, screens, schedules, playlists]);

  if (!ready || !info) return <Modal open onClose={onClose} title="Onde passa" icon="monitor"><Loading /></Modal>;

  const toggle = (id) => setChecked(() => { const n = new Set(on); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = chosenScreens(t, screens);
  const reached = chosen.filter((sc) => info.blocks.some((b) => on.has(b.id) && blocksForScreens({ screenIds: [sc.id] }, { screens, schedules, playlists }).blocks.some((x) => x.id === b.id)));
  const total = chosen.length;

  const save = async () => {
    setBusy(true);
    try {
      const changes = applyMediaBlocks(mediaIds, [...on], playlists);
      if (changes.length) {
        await api.batch(changes.map((c) => ({ op: 'update', path: `${base}/playlists/${c.id}`, data: { items: c.items, updatedAt: api.NOW } })));
        await rebuildManifests(companyId);
      }
      const n = mediaIds.length;
      toast(reached.length
        ? `${n === 1 ? 'A mídia passa' : `As ${n} mídias passam`} em ${reached.length} ${reached.length === 1 ? 'tela' : 'telas'}. As TVs recebem em segundos.`
        : changes.length ? 'Blocos salvos. Ainda não passa em nenhuma tela: falta grade publicada.' : 'Nada mudou.');
      onClose();
    } catch (e) {
      toast(e.message || 'Não deu para salvar agora.', 'offline');
    } finally {
      setBusy(false);
    }
  };

  const Row = ({ b, extra }) => (
    <label className={`vx-where-row ${on.has(b.id) ? 'is-on' : ''}`}>
      <input type="checkbox" checked={on.has(b.id)} onChange={() => toggle(b.id)} />
      <span><b>{b.name}</b><small>{extra}</small></span>
    </label>
  );

  return (
    <Modal open onClose={onClose} width={720} icon="monitor" title={title || 'Onde a mídia passa'}
      subtitle={mediaIds.length === 1 ? 'Escolha as telas e o bloco: é o caminho da mídia até a TV.' : `${mediaIds.length} mídias: escolha as telas e os blocos.`}
      footer={(
        <>
          <p className={`vx-where-sum ${on.size ? '' : 'is-warn'}`}>
            {on.size === 0 ? <><Icon name="alert" />Sem bloco marcado, a mídia não passa em nenhuma tela.</>
              : total ? <><Icon name="check" />Vai passar em {reached.length} de {total} {total === 1 ? 'tela escolhida' : 'telas escolhidas'}.</> : 'Escolha as telas.'}
          </p>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="check" loading={busy} onClick={save}>Salvar</Button>
        </>
      )}>
      <section className="vx-where-sec">
        <h3><span>1</span>Em quais telas</h3>
        <p className="vx-help">Marque as telas direto ou use um grupo para replicar em várias de uma vez. O grupo é opcional.</p>
        <Targets value={t} onChange={setTarget} units={units} groups={groups} screens={screens} />
      </section>
      <section className="vx-where-sec">
        <h3><span>2</span>Em qual bloco</h3>
        {total === 0 ? <p className="vx-help">Escolha pelo menos uma tela para ver os blocos que passam nela.</p> : (
          <>
            {info.blocks.length > 0 && (
              <>
                <p className="vx-help">As grades {total === 1 ? 'desta tela usam' : `destas ${total} telas usam`} {info.blocks.length} {info.blocks.length === 1 ? 'bloco' : 'blocos'}. Marque em qual a mídia entra (pode ser mais de um):</p>
                <div className="vx-where-list">
                  {info.blocks.map((b) => <Row key={b.id} b={b} extra={`Chega em ${b.reach} de ${total} ${total === 1 ? 'tela' : 'telas'} · ${b.grades.join(', ')}`} />)}
                </div>
              </>
            )}
            {info.noGrade.length > 0 && (
              <div className="vx-where-warn">
                <Icon name="alert" />
                <span>{info.noGrade.length === total ? 'Nenhuma dessas telas tem grade publicada' : `${info.noGrade.map((s) => s.name).join(', ')} ${info.noGrade.length === 1 ? 'não tem' : 'não têm'} grade publicada`}: a mídia só passa depois de uma grade ligar um bloco a ela.</span>
                <Button size="sm" icon="eye" onClick={() => { onClose(); tour.start('grades', { has: { schedules: schedules.length } }); }}>Me mostre como</Button>
              </div>
            )}
          </>
        )}
        {info.otherBlocks.length > 0 && (
          <details className="vx-where-others" open={showOthers} onToggle={(e) => setShowOthers(e.currentTarget.open)}>
            <summary>Outros blocos ({info.otherBlocks.length}) que não chegam nessas telas</summary>
            <div className="vx-where-list">
              {info.otherBlocks.map((b) => <Row key={b.id} b={b} extra={b.inGrade ? 'Passa em outras telas' : 'Ainda não está em nenhuma grade publicada'} />)}
            </div>
          </details>
        )}
      </section>
    </Modal>
  );
}
