// O "aparelho" por trás do player: Android (plugin VerticeHost), Windows (Electron) ou navegador.
// O menu do operador, o diagnóstico e a atualização automática só falam com este módulo.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { desktop, isNative } from './platform.js';

const Native = isNative ? registerPlugin('VerticeHost') : null;

/** android | electron | web */
export const shell = desktop ? 'electron' : isNative ? 'android' : 'web';

/** Atalhos de configuração do sistema mostrados no menu (chave → rótulo). */
export const SYSTEM_SETTINGS = shell === 'android'
  ? [
    ['wifi', 'Wi-Fi e rede'],
    ['tela', 'Tela e resolução'],
    ['som', 'Som'],
    ['data', 'Data e hora'],
    ['sobrepor', 'Permitir abrir sozinho ao ligar'],
    ['instalar', 'Permitir instalar atualizações'],
    ['inicial', 'Tela inicial padrão'],
    ['app', 'Permissões do Vértice Player'],
    ['geral', 'Todas as configurações'],
  ]
  : shell === 'electron'
    ? [
      ['wifi', 'Wi-Fi'],
      ['rede', 'Rede e internet'],
      ['tela', 'Tela e resolução'],
      ['som', 'Som'],
      ['energia', 'Energia e suspensão'],
      ['data', 'Data e hora'],
      ['geral', 'Configurações do Windows'],
    ]
    : [];

/** Ações do player disponíveis neste aparelho (o menu só mostra o que funciona aqui). */
export const can = {
  restart: shell !== 'web',
  quit: shell !== 'web',
  minimize: shell === 'electron',
  window: shell === 'electron',
  otherLauncher: shell === 'android',
  screenshot: shell !== 'web',
  tasks: shell === 'android',
  stayFront: shell !== 'web',
  launcher: shell !== 'web',
};

export const host = {
  reload() {
    if (shell === 'electron') return desktop.app('reload');
    location.reload();
    return Promise.resolve(true);
  },
  restart() {
    if (shell === 'electron') return desktop.app('restart');
    if (shell === 'android') return Native.restart();
    location.reload();
    return Promise.resolve(true);
  },
  quit() {
    if (shell === 'electron') return desktop.app('quit');
    if (shell === 'android') return Native.exit();
    return Promise.resolve(false);
  },
  minimize: () => (shell === 'electron' ? desktop.app('minimize') : Promise.resolve(false)),
  setFullscreen: (on) => (shell === 'electron' ? desktop.app(on ? 'fullscreen' : 'window') : Promise.resolve(false)),
  /** Electron: { fullscreen, monitores } e avisos quando muda. */
  windowState: () => (shell === 'electron' ? desktop.janela() : Promise.resolve({ fullscreen: true, monitores: 1 })),
  onWindowState: (cb) => (shell === 'electron' && desktop.onJanela ? desktop.onJanela(cb) : () => {}),
  otherLauncher: () => (shell === 'android' ? Native.otherLauncher() : Promise.resolve(false)),
  /**
   * Tela inicial padrão. Android: o Vértice é o launcher (botão início e ligar caem no player)?
   * Windows: abre junto com o Windows? → { isDefault, currentName, canOverlay, kind } ou null.
   */
  async launcherState() {
    try {
      if (shell === 'electron') return (await desktop.launcher?.()) || null;
      if (shell === 'android') return { ...(await Native.launcherState()), kind: 'android' };
    } catch { /* APK antigo */ }
    return null;
  },
  async makeDefaultLauncher() {
    if (shell === 'electron') return (await desktop.makeDefaultLauncher?.()) ?? false;
    if (shell === 'android') {
      // { opened, how } — how: 'dono', 'ja', 'papel', 'escolha', 'config' ou 'travada' (Android TV).
      try { return await Native.makeDefaultLauncher(); } catch { return Native.otherLauncher().then(() => ({ opened: true })); }
    }
    return false;
  },
  /**
   * Libera tudo pelo depurador da própria TV (como o ADB): tela inicial, sobrepor, instalar, alarmes
   * e bateria. A TV pergunta "Permitir depuração?" na primeira vez. { ok, code?, message?, results, state }
   */
  async adbSetup() {
    if (shell !== 'android') return { ok: false, code: 'so-android', message: 'Só no player Android.' };
    try { return await Native.adbSetup(); } catch (e) { return { ok: false, code: 'apk-antigo', message: 'Atualize o player para usar este botão.' }; }
  },
  /** Voltar sozinho para a frente: { on, sec }. APK antigo (sem o método) ou navegador: ignora. */
  async setStayFront(cfg) {
    const v = { on: !!cfg?.on, sec: Number(cfg?.sec) || 30 };
    try {
      if (shell === 'electron') return (await desktop.stayFront?.(v)) ?? false;
      if (shell === 'android') return (await Native.setStayFront(v))?.ok ?? true;
    } catch { /* aparelho sem suporte */ }
    return false;
  },
  openSettings(chave, { backInSec = 0 } = {}) {
    if (shell === 'electron') return desktop.settings(chave);
    if (shell === 'android') return Native.openSettings({ screen: chave, backInSec });
    return Promise.resolve(false);
  },

  /** { freeBytes, totalBytes, mediaBytes, mediaFiles } (o que o aparelho souber informar). */
  async storage() {
    try {
      if (shell === 'electron') return await desktop.storage();
      if (shell === 'android') return await Native.storage();
      const e = await navigator.storage?.estimate?.();
      return e ? { freeBytes: e.quota - e.usage, totalBytes: e.quota, mediaBytes: e.usage } : {};
    } catch {
      return {};
    }
  },

  /** Foto da tela como data URL JPEG (null onde não dá). */
  async screenshot() {
    if (shell === 'electron') return desktop.screenshot();
    if (shell === 'android') return (await Native.screenshot()).image;
    return null;
  },

  /** Informações do app nativo (Android): versão do APK, pode instalar, conteúdo aplicado. */
  async nativeInfo() {
    if (shell !== 'android') return null;
    try {
      return await Native.getInfo();
    } catch {
      return null;
    }
  },

  /** GET de texto sem CORS no Android (o GitHub não libera CORS para downloads). */
  async fetchText(url) {
    if (shell === 'android') {
      const r = await Native.fetchText({ url });
      return r.text;
    }
    if (shell === 'electron' && desktop.fetchText) return desktop.fetchText(url);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },

  /*
   * Tarefas agendadas e sobreposição sobre outros apps (APK 0.3.9 ou mais novo). Num APK antigo os métodos não
   * existem: a chamada falha, quem chama ignora e o resto do player segue igual.
   */
  /** Alarmes do Android: [{ at, action, pkg }] (substitui os anteriores). */
  scheduleTasks: (events) => (shell === 'android' ? Native.scheduleTasks({ events }) : Promise.resolve(false)),
  /** Sai do player para a tela normal da TV (action 'tv') ou para um app (action 'app', pkg). */
  launch: (action, pkg = '') => (shell === 'android' ? Native.launch({ action, pkg }) : Promise.resolve(false)),
  /** Apps que abrem neste aparelho: [{ pkg, label, home }]. */
  listApps: async () => (shell === 'android' ? (await Native.listApps()).apps || [] : []),
  /** Manutenção que um alarme pediu enquanto o player estava fechado ('restart' | 'clearCache' | 'update' | ''). */
  takePendingTask: async () => (shell === 'android' ? (await Native.takePendingTask()).task || '' : ''),
  /** Sobreposição desenhada por cima de outros apps (só quando o player sai da frente). */
  setOverlay: (html, otherApps) => (shell === 'android' ? Native.setOverlay({ html: html || '', otherApps: !!otherApps }) : Promise.resolve(false)),

  native: Native,
  isNativePlatform: () => Capacitor.isNativePlatform(),
};
