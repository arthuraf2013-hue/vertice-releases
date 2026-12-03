import { useMemo, useState } from 'react';
import { blocksForScreens, applyMediaBlocks, mediaScreens, chosenScreens, onlyAtFromTarget, targetFromOnlyAt, quickPathOps, QUICK_GRADE_NAME } from '@vertice/shared';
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
 * por unidade; o grupo é opcional) e marque em quais blocos a mídia entra. A escolha das telas vira a
 * segmentação da mídia (onlyAt): mesmo que o bloco vá para outras telas, ela só passa nas marcadas.
 * Telas sem grade ganham o atalho "Passar o dia todo" (bloco Principal + Grade principal).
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
  const media = useCol(`${base}/media`);
  const ready = screens && groups && units && schedules && playlists && media;

  // Começa nas telas onde a mídia já passa; mídia nova começa em todas (se houver uma tela só) ou vazia.
  const [target, setTarget] = useState(null);
  const [checked, setChecked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showOthers, setShowOthers] = useState(false);

  const t = useMemo(() => {
    if (target || !ready) return target;
    const saved = targetFromOnlyAt(media.find((m) => m.id === mediaIds[0])?.onlyAt);
    if (saved) return saved;
    const where = mediaScreens(mediaIds[0], { screens, schedules, playlists, media });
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

  // Segmentação: grava onde cada mídia pode passar (só o que mudou).
  const onlyAt = onlyAtFromTarget(t);
  // Só quando a escolha de telas foi mexida: abrir e salvar não segmenta a mídia sem querer.
  const segOps = () => (target === null ? [] : mediaIds.flatMap((id) => {
    const m = media.find((x) => x.id === id);
    if (!m || JSON.stringify(m.onlyAt || null) === JSON.stringify(onlyAt)) return [];
    return [{ op: 'update', path: `${base}/media/${id}`, data: { onlyAt } }];
  }));

  /** Atalho: as telas sem grade passam a tocar estas mídias o dia todo. */
  const quick = async () => {
    setBusy(true);
    try {
      const r = quickPathOps({ mediaIds, screenIds: info.noGrade.map((s) => s.id), playlists, schedules, base, newId: api.newId, NOW: api.NOW });
      await api.batch([...r.ops, ...segOps()]);
      await rebuildManifests(companyId);
      const n = info.noGrade.length;
      toast(`Pronto: ${n === 1 ? 'a tela passa' : `as ${n} telas passam`} ${mediaIds.length === 1 ? 'a mídia' : 'as mídias'} o dia todo (bloco Principal, ${QUICK_GRADE_NAME}). As TVs recebem em segundos.`);
      onClose();
    } catch (e) {
      toast(e.message || 'Não deu para salvar agora.', 'offline');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const changes = applyMediaBlocks(mediaIds, [...on], playlists);
      const seg = segOps();
      if (changes.length || seg.length) {
        await api.batch([...changes.map((c) => ({ op: 'update', path: `${base}/playlists/${c.id}`, data: { items: c.items, updatedAt: api.NOW } })), ...seg]);
        await rebuildManifests(companyId);
      }
      const n = mediaIds.length;
      toast(reached.length
        ? `${n === 1 ? 'A mídia passa' : `As ${n} mídias passam`} em ${reached.length} ${reached.length === 1 ? 'tela' : 'telas'}. As TVs recebem em segundos.`
        : changes.length || seg.length ? 'Salvo. Ainda não passa em nenhuma tela: falta grade publicada.' : 'Nada mudou.');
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
          <p className={`vx-where-sum ${on.size && (!total || reached.length) ? '' : 'is-warn'}`}>
            {on.size === 0 ? <><Icon name="alert" />Sem bloco marcado, a mídia não passa em nenhuma tela.</>
              : total && !reached.length ? <><Icon name="alert" />Ainda não passa em nenhuma das {total} {total === 1 ? 'tela escolhida' : 'telas escolhidas'}.</>
              : total ? <><Icon name="check" />Vai passar em {reached.length} de {total} {total === 1 ? 'tela escolhida' : 'telas escolhidas'}.</> : 'Escolha as telas.'}
          </p>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="check" loading={busy} onClick={save}>Salvar</Button>
        </>
      )}>
      <section className="vx-where-sec">
        <h3><span>1</span>Em quais telas</h3>
        <p className="vx-help">Marque as telas direto, por unidade ou por grupo. A mídia só passa nas telas marcadas, mesmo que o bloco vá para outras. Tela nova na unidade ou no grupo marcado já entra.</p>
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
                <span>{info.noGrade.length === total ? 'Nenhuma dessas telas tem grade publicada' : `${info.noGrade.map((s) => s.name).join(', ')} ${info.noGrade.length === 1 ? 'não tem' : 'não têm'} grade publicada`}. O jeito mais rápido: passar o dia todo, sem montar grade.</span>
                <div className="vx-where-warn-actions">
                  <Button size="sm" variant="primary" icon="play" loading={busy} onClick={quick}>Passar o dia todo {info.noGrade.length === 1 ? 'nesta tela' : `nessas ${info.noGrade.length} telas`}</Button>
                  <Button size="sm" variant="ghost" icon="eye" onClick={() => { onClose(); tour.start('grades', { has: { schedules: schedules.length } }); }}>Montar grade</Button>
                </div>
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
