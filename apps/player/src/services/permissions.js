// Permissões que o player Android exige antes de começar (tela "Permissões do player").
// O estado vem de host.launcherState(): { isDefault, deviceOwner, canAutoOpen, canOverlay, canInstall, exactAlarms, noBatteryLimit }.
// APK antigo não informa alguns campos: o que não veio não é cobrado.

export const PERMISSIONS = [
  {
    key: 'inicial', title: 'Tela inicial: Vértice Player', open: 'launcher',
    why: 'Ao ligar a TV e ao apertar o botão início, cai direto no player.',
    hint: 'Escolha "Vértice Player" e depois "Sempre".',
    ok: (s) => !!(s.isDefault || s.deviceOwner),
    // Android TV / Google TV: o launcher do sistema sempre ganha. Com "Sobrepor" o player abre ao ligar
    // do mesmo jeito, então não trava a TV aqui (fica o aviso e o ADB como opção).
    na: (s) => !!(s.homeLocked && (s.canAutoOpen ?? s.canOverlay)),
    naText: 'Esta TV não deixa trocar a tela inicial pela tela; o player abre ao ligar pela permissão "Sobrepor". Para fixar, use o ADB abaixo.',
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

/** Situação de cada permissão: 'ok', 'na' (a TV não deixa, mas tem outro jeito), 'skipped' (pulada) ou 'missing'. */
export function permissionList(state, skipped = []) {
  if (!state || state.kind !== 'android') return [];
  return PERMISSIONS.map((p) => ({
    ...p,
    status: p.ok(state) ? 'ok' : p.na?.(state) ? 'na' : skipped.includes(p.key) ? 'skipped' : 'missing',
  }));
}

/** Falta alguma? (enquanto faltar, o player mostra a tela de permissões no lugar da programação) */
export const permissionsPending = (state, skipped = []) => permissionList(state, skipped).some((p) => p.status === 'missing');
