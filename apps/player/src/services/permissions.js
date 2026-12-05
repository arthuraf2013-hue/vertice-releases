// Permissões que o player Android exige antes de começar (tela "Permissões do player").
// O estado vem de host.launcherState(): { isDefault, deviceOwner, canAutoOpen, canOverlay, canInstall, exactAlarms, noBatteryLimit }.
// APK antigo não informa alguns campos: o que não veio não é cobrado.

export const PERMISSIONS = [
  {
    key: 'inicial', title: 'Tela inicial: Vértice Player', open: 'launcher',
    why: 'Ao ligar a TV e ao apertar o botão início, cai direto no player.',
    hint: 'Escolha "Vértice Player" e depois "Sempre".',
    ok: (s) => !!(s.isDefault || s.deviceOwner),
    // Google TV / Android TV: a tela inicial do sistema sempre ganha e nenhum app a substitui. Aí o
    // item nem aparece: o player abre ao ligar e ao sair do modo de espera pelo "Sobrepor" + vigia.
    hidden: (s) => !!s.homeLocked,
  },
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
];

/** Situação de cada permissão: 'ok', 'skipped' (pulada) ou 'missing'. Itens que a TV não tem nem aparecem. */
export function permissionList(state, skipped = []) {
  if (!state || state.kind !== 'android') return [];
  return PERMISSIONS.filter((p) => !p.hidden?.(state)).map((p) => ({
    ...p,
    status: p.ok(state) ? 'ok' : skipped.includes(p.key) ? 'skipped' : 'missing',
  }));
}

/** Falta alguma? (enquanto faltar, o player mostra a tela de permissões no lugar da programação) */
export const permissionsPending = (state, skipped = []) => permissionList(state, skipped).some((p) => p.status === 'missing');
