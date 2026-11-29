import { useMemo, useState } from 'react';
import {
  BUSINESS_PROFILE_OPTIONS, businessProfile, companyProfile, profilePlan, studioPresets, STUDIO_TEMPLATES, normalizeHours, normalizeOverlay, APP_KINDS,
} from '@vertice/shared';
import { useSession } from '../session.jsx';
import { useCol } from '../data/hooks.js';
import { api } from '../data/api.js';
import { Button, Card, Loading, useToast, Chip, Toggle } from '../ui/kit.jsx';
import { rebuildManifests } from '../data/manifests.js';
import { Icon } from '../ui/Icon.jsx';
import { useTour } from '../ui/Tour.jsx';

const dayText = (days) => {
  const d = [...days].sort();
  if (d.length === 7) return 'Todos os dias';
  if (d.join() === '1,2,3,4,5,6') return 'Seg a sáb';
  if (d.join() === '1,2,3,4,5') return 'Seg a sex';
  return d.map((x) => ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][x]).join(', ');
};

/**
 * Empresa › Perfil do negócio: o tipo de comércio vira um kit (blocos nomeados com o que colocar,
 * grade em rascunho com os horários do ramo e letreiro sugerido). A Vera usa o perfil no tutorial.
 */
export function BusinessProfile() {
  const { company, base, can, companyId } = useSession();
  const toast = useToast();
  const tour = useTour();
  const playlists = useCol(`${base}/playlists`);
  const schedules = useCol(`${base}/schedules`);
  const overlays = useCol(`${base}/overlays`);
  const screens = useCol(`${base}/screens`);
  const media = useCol(`${base}/media`, { where: [['type', '==', 'app']] });
  const [withPieces, setWithPieces] = useState(true);
  const current = companyProfile(company);
  const [pick, setPick] = useState(current || null);
  const [busy, setBusy] = useState(false);
  const hours = normalizeHours(company?.hours);
  const plan = useMemo(() => (pick ? profilePlan(pick, { hours: hours.enabled ? hours : null, playlists: playlists || [], screens: screens || [] }) : null),
    [pick, hours.enabled, hours.open, hours.close, playlists, screens]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!playlists || !schedules || !overlays || !screens || !media) return <Loading />;
  const pieces = plan ? studioPresets(plan.profile.key, { companyName: company?.name || '' }) : [];
  const admin = can('admin');
  const blockName = (key) => plan?.playlists.find((b) => b.key === key)?.name || key;

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const ids = {};
      let made = 0;
      for (const b of plan.playlists) {
        if (b.existingId) { ids[b.key] = b.existingId; continue; }
        ids[b.key] = await api.add(`${base}/playlists`, { name: b.name, notes: b.notes, items: [], fromProfile: plan.profile.key, createdAt: api.NOW, updatedAt: api.NOW });
        made += 1;
      }
      // Peças prontas do Estúdio, cada uma no bloco que combina (sem repetir as que já existem).
      let piecesMade = 0;
      if (withPieces) {
        const touched = new Map();
        for (const pc of pieces) {
          if (media.some((m) => m.fromProfile === plan.profile.key && m.name === pc.label)) continue;
          const id = await api.add(`${base}/media`, {
            type: 'app', name: pc.label, app: { kind: 'studio', config: { template: pc.template, theme: pc.theme, colors: null, imageMediaId: '', fields: pc.fields } },
            defaultDurationSec: null, sizeBytes: 0, fromProfile: plan.profile.key, createdAt: api.NOW, updatedAt: api.NOW,
          });
          piecesMade += 1;
          const pid = ids[pc.block];
          if (pid) touched.set(pid, [...(touched.get(pid) || []), id]);
        }
        for (const [pid, mids] of touched) {
          const cur = playlists.find((x) => x.id === pid)?.items || [];
          await api.update(`${base}/playlists/${pid}`, { items: [...cur, ...mids.map((mediaId) => ({ mediaId, durationSec: null, validFrom: null, validTo: null }))], updatedAt: api.NOW });
        }
        if (touched.size && plan.playlists.some((b) => b.existingId)) rebuildManifests(companyId).catch(() => {});
      }
      const sameSchedule = schedules.find((s) => s.name === plan.schedule.name);
      if (!sameSchedule && plan.schedule.slots.length) {
        await api.add(`${base}/schedules`, {
          name: plan.schedule.name, status: 'draft', priority: 0, groupIds: [], screenIds: plan.schedule.screenIds,
          slots: plan.schedule.slots.map(({ days, start, end, block }) => ({ days, start, end, playlistId: ids[block] })),
          fallbackPlaylistId: ids[plan.schedule.fallback] || '', fromProfile: plan.profile.key, createdAt: api.NOW, updatedAt: api.NOW,
        });
      }
      if (!overlays.some((o) => o.name === plan.overlay.name)) {
        const o = normalizeOverlay({ ...plan.overlay, active: false });
        delete o.id;
        await api.add(`${base}/overlays`, { ...o, createdAt: api.NOW, updatedAt: api.NOW });
      }
      await api.update(base, { profile: { segment: plan.profile.key, appliedAt: Date.now() } });
      toast(`Kit de ${plan.profile.label.toLowerCase()} montado: ${made} bloco(s) novo(s), ${piecesMade} peça(s) do Estúdio, grade em rascunho e letreiro sugerido (desligado).`);
    } catch (e) {
      toast(e.message || 'Não deu para montar o kit agora.', 'offline');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vx-stack">
      <Card title="Qual é o seu negócio?" icon="building">
        <p className="vx-help">Com o tipo do negócio, a Vera monta os blocos com nome e o que colocar em cada um, uma grade com os horários típicos do ramo e um letreiro. Também melhora a estimativa de audiência.</p>
        <div className="vx-profile-grid" data-guide="profile-pick" role="radiogroup" aria-label="Tipo de negócio">
          {BUSINESS_PROFILE_OPTIONS.map((o) => {
            const p = businessProfile(o.value);
            return (
              <button key={o.value} type="button" role="radio" aria-checked={pick === o.value} disabled={!admin}
                className={`vx-profile-tile ${pick === o.value ? 'is-on' : ''}`} onClick={() => setPick(o.value)}>
                <Icon name={p.icon} /><span>{o.label}</span>
                {current === o.value && <small>atual</small>}
              </button>
            );
          })}
        </div>
      </Card>

      {plan && (
        <Card title={`O kit de ${plan.profile.label.toLowerCase()}`} icon="sparkles" data-guide="profile-preview"
          actions={admin && (
            <Button variant="primary" icon="sparkles" data-guide="profile-apply" loading={busy} onClick={apply}>
              {current === plan.profile.key ? 'Completar o kit' : 'Montar o kit'}
            </Button>
          )}>
          <div className="vx-profile-plan">
            <section>
              <h4><Icon name="playlist" />Blocos</h4>
              <ul>
                {plan.playlists.map((b) => (
                  <li key={b.key}><b>{b.name}</b>{b.existingId && <Chip tone="online">já existe</Chip>}<span>{b.notes}</span></li>
                ))}
              </ul>
            </section>
            <section>
              <h4><Icon name="calendar" />Grade (fica em rascunho)</h4>
              <ul>
                {plan.schedule.slots.map((s, i) => <li key={i}><b>{s.start}–{s.end}</b><span>{dayText(s.days)} · {blockName(s.block)}</span></li>)}
                <li><b>Fora disso</b><span>{blockName(plan.schedule.fallback)}</span></li>
              </ul>
              {hours.enabled && <p className="vx-faint">Ajustada ao expediente da empresa ({hours.open}–{hours.close}).</p>}
            </section>
            <section>
              <h4><Icon name="megaphone" />Letreiro sugerido</h4>
              <p className="vx-profile-ticker">{plan.overlay.text}</p>
              <p className="vx-faint">Fica desligado em Sobreposição até você conferir e ligar.</p>
              <h4><Icon name="palette" />Peças do Estúdio</h4>
              <ul>
                {pieces.map((pc) => <li key={pc.key}><b>{pc.label}</b><span>{STUDIO_TEMPLATES[pc.template].label} · {blockName(pc.block)}</span></li>)}
              </ul>
              {admin && <Toggle checked={withPieces} onChange={setWithPieces} label="Criar as peças junto com o kit" />}
              <h4><Icon name="apps" />Aplicativos que combinam</h4>
              <div className="vx-row vx-row-tight" style={{ flexWrap: 'wrap' }}>{plan.apps.map((k) => <Chip key={k}>{APP_KINDS[k]?.label || k}</Chip>)}</div>
            </section>
          </div>
          {current === plan.profile.key && (
            <div className="vx-row vx-row-tight vx-profile-next">
              <span>Próximo passo: colocar as fotos e os vídeos nos blocos.</span>
              <Button size="sm" icon="eye" onClick={() => tour.start('midias', { segment: current, has: {} })}>Me mostre na tela</Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
