// Permissões que o player Android exige antes de começar (tela "Permissões do player").
// Usar como tela inicial é opcional e fica só no menu do operador (não aparece aqui).
// O estado vem de host.launcherState(): { isDefault, deviceOwner, canAutoOpen, canOverlay, canInstall, exactAlarms, noBatteryLimit }.
// APK antigo não informa alguns campos: o que não veio não é cobrado.

export const PERMISSIONS = [
  {
    key: 'sobrepor', title: 'Sobrepor a outros apps', open: 'sobrepor',
    why: 'Deixa o player voltar sozinho para a frente e abrir ao ligar.',
    hint: 'Ative "Permitir sobrepor a outros apps" para o Vértice Player e volte.',
    ok: (s) => !!(s.canAutoOpen ?? s.canOverlay ?? true) || !!s.deviceOwner,
  },
  {
    key: 'instalar', title: 'Instalar atualizações', open: 'instalar',
    why: 'O player se atualiza sozinho, sem ninguém ir até a TV.',
    hint: 'Ative "Permitir desta fonte" para o Vértice Player e volte.',
    ok: (s) => s.canInstall !== false || !!s.deviceOwner,
  },
  {
    key: 'alarmes', title: 'Alarmes e lembretes', open: 'alarmes',
    why: 'Tarefas agendadas e o "voltar para a frente" acontecem na hora certa.',
    hint: 'Ative "Permitir definir alarmes e lembretes" e volte.',
    ok: (s) => s.exactAlarms !== false,
  },
  {
    key: 'bateria', title: 'Sem economia de bateria', open: 'bateria',
    why: 'O Android não fecha nem atrasa o player para economizar energia.',
    hint: 'Confirme "Permitir" na pergunta do Android.',
    ok: (s) => s.noBatteryLimit !== false,
  },
  {
    key: 'localizacao', title: 'Localização', open: 'geo', only: 'location',
    why: 'Esta tela está num veículo: o painel acompanha onde ela está, em tempo real.',
    hint: 'Escolha "Permitir" (o tempo todo ou enquanto usa o app).',
    ok: (s) => s.location !== false,
  },
  {
    key: 'gps', title: 'GPS ligado', open: 'gps', only: 'location',
    why: 'Sem o GPS ligado o aparelho não sabe onde está.',
    hint: 'Ligue "Usar localização" e volte.',
    ok: (s) => s.gps !== false,
  },
];

/** Situação de cada permissão: 'ok', 'skipped' (pulada) ou 'missing'. Itens que a TV não tem nem aparecem. */
export function permissionList(state, skipped = [], opts = {}) {
  if (!state || state.kind !== 'android') return [];
  return PERMISSIONS.filter((p) => !p.hidden?.(state) && (!p.only || opts[p.only])).map((p) => ({
    ...p,
    status: p.ok(state) ? 'ok' : skipped.includes(p.key) ? 'skipped' : 'missing',
  }));
}

/** Falta alguma? (enquanto faltar, o player mostra a tela de permissões no lugar da programação) */
export const permissionsPending = (state, skipped = [], opts = {}) => permissionList(state, skipped, opts).some((p) => p.status === 'missing');
