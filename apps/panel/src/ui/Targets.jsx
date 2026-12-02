import { PillGroup, Toggle } from './kit.jsx';

/** Onde vale (sobreposição, tarefa agendada): todas as telas, ou unidades, grupos e telas escolhidos. */
export function Targets({ value, onChange, units = [], groups = [], screens = [], disabled }) {
  const v = { allScreens: true, unitIds: [], groupIds: [], screenIds: [], ...value };
  const set = (p) => onChange({ ...v, ...p });
  return (
    <div className="vx-form">
      <Toggle label="Todas as telas da empresa" checked={v.allScreens} onChange={(allScreens) => set({ allScreens })} disabled={disabled} />
      {!v.allScreens && (
        <>
          {units.length > 0 && <PillGroup label="Unidades" value={v.unitIds} onChange={(unitIds) => set({ unitIds })} options={units.map((u) => ({ value: u.id, label: u.name }))} />}
          {groups.length > 0 && <PillGroup label="Grupos" value={v.groupIds} onChange={(groupIds) => set({ groupIds })} options={groups.map((g) => ({ value: g.id, label: g.name }))} />}
          <PillGroup label="Telas" value={v.screenIds} onChange={(screenIds) => set({ screenIds })} options={screens.map((s) => ({ value: s.id, label: s.name }))} />
        </>
      )}
      {screens.length > 0 && <ReachLine value={v} screens={screens} />}
    </div>
  );
}

/** Quantas telas o alvo alcança. */
export function reachCount(t, screens) {
  if (t.allScreens !== false) return screens.length;
  return screens.filter((s) => (t.screenIds || []).includes(s.id)
    || (!!s.unitId && (t.unitIds || []).includes(s.unitId))
    || (t.groupIds || []).some((g) => (s.groupIds || []).includes(g))).length;
}

export const WEEKDAY_OPTIONS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((label, value) => ({ value, label }));

/** "Alcança 3 de 8 telas: Caixa, Vitrine e Centro." — para conferir a escolha sem abrir nada. */
function ReachLine({ value, screens }) {
  const list = value.allScreens !== false ? screens : screens.filter((s) => (value.screenIds || []).includes(s.id)
    || (!!s.unitId && (value.unitIds || []).includes(s.unitId))
    || (value.groupIds || []).some((g) => (s.groupIds || []).includes(g)));
  const names = list.slice(0, 4).map((s) => s.name);
  const rest = list.length - names.length;
  const text = !list.length ? 'Nenhuma tela escolhida ainda.'
    : `Alcança ${list.length} de ${screens.length} ${screens.length === 1 ? 'tela' : 'telas'}: ${names.join(', ')}${rest > 0 ? ` e mais ${rest}` : ''}.`;
  return <p className={`vx-reach-line ${list.length ? '' : 'is-empty'}`}>{text}</p>;
}
