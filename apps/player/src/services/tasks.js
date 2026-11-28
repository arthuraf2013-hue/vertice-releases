// Tarefas agendadas do launcher (Telas › Tarefas agendadas no painel).
//  - Android: a programação vira alarmes do sistema, que disparam mesmo com outro app na frente
//    (voltar ao player, ir para a TV, abrir um app, reiniciar, limpar o cache, procurar atualização).
//  - Windows e navegador: só a manutenção, por relógio dentro do player.
// Os períodos fora do player vão no sinal de vida, para o serviço de alertas não avisar à toa.
import { taskEvents, handoffNow, awayWindows } from '@vertice/shared';
import { can, host, shell } from './host.js';

const EVERY_MS = 30_000;
const RESYNC_MS = 6 * 3600_000;
const HANDED_KEY = 'vx.tasks.handed';

/**
 * @param {{ device: object, updater: object, isBusy: () => boolean }} deps
 *   isBusy: pareamento ou menu do operador aberto (não sai da frente nessa hora).
 */
export function startTasks({ device, updater, isBusy }) {
  let lastKey = '';
  let lastSync = 0;
  let lastTick = Date.now();
  let appsAt = 0;

  const manifest = () => device.getState().manifest;

  async function run(action) {
    console.info('[vx] tarefa agendada:', action);
    if (action === 'restart') return host.restart();
    if (action === 'update') return updater?.check({ interactive: false });
    if (action === 'clearCache') {
      // Apaga o que não está mais na programação e recarrega o player (baixa de novo o que faltar).
      try { await device.cache.sync(manifest()?.assets || [], () => {}); } catch { /* segue */ }
      try { if ('caches' in window) for (const k of await caches.keys()) if (!k.startsWith('vx-media')) await caches.delete(k); } catch { /* segue */ }
      return host.reload();
    }
    return null;
  }

  async function sync(force = false) {
    const m = manifest();
    const tasks = m?.tasks || [];
    const hours = m?.hours || null;
    const now = new Date();
    device.setAway(awayWindows(tasks, hours, now, 48));
    if (!can.tasks) return;
    const events = taskEvents(tasks, hours, now, 48).map(({ at, action, pkg }) => ({ at, action, pkg }));
    const key = JSON.stringify(events);
    if (!force && key === lastKey && Date.now() - lastSync < RESYNC_MS) return;
    try {
      await host.scheduleTasks(events);
      lastKey = key;
      lastSync = Date.now();
    } catch (e) {
      console.warn('[vx] tarefas: este APK ainda não agenda (atualize o app)', e?.message || e);
    }
  }

  /** Ligou (ou chegou programação nova) no meio de um período da TV/app: vai para lá uma vez. */
  async function handoff() {
    if (!can.tasks || isBusy()) return;
    const m = manifest();
    const h = handoffNow(m?.tasks || [], m?.hours || null, new Date());
    if (!h) return;
    const win = awayWindows(m.tasks, m.hours, new Date(), 48)[0];
    const key = `${h.taskId}:${win?.f || ''}`;
    let done = '';
    try { done = localStorage.getItem(HANDED_KEY) || ''; } catch { /* sem armazenamento */ }
    if (done === key) return; // a pessoa voltou ao player de propósito: não insiste
    try { localStorage.setItem(HANDED_KEY, key); } catch { /* segue */ }
    try { await host.launch(h.action, h.pkg); } catch (e) { console.warn('[vx] tarefas: não abriu', e?.message || e); }
  }

  async function reportApps() {
    if (!can.tasks || Date.now() - appsAt < 12 * 3600_000) return;
    appsAt = Date.now();
    try { device.setApps(await host.listApps()); } catch { /* APK antigo */ }
  }

  async function tick() {
    const now = Date.now();
    if (can.tasks) {
      // Manutenção que o alarme pediu (o Android abriu o player para isso).
      try {
        const t = await host.takePendingTask();
        if (t) await run(t);
      } catch { /* APK antigo */ }
    } else {
      // Sem alarmes do sistema: o próprio player confere a hora.
      const m = manifest();
      const due = taskEvents(m?.tasks || [], m?.hours || null, new Date(lastTick), 1)
        .filter((e) => e.at <= now && ['restart', 'clearCache', 'update'].includes(e.action));
      lastTick = now;
      for (const e of due) await run(e.action);
    }
    await sync();
    await reportApps();
  }

  const timer = setInterval(tick, EVERY_MS);
  setTimeout(tick, 5000);
  return {
    /** Programação nova chegou (o App chama a cada manifesto). */
    refresh: () => sync(true).then(handoff),
    stop: () => clearInterval(timer),
    run,
  };
}

export const tasksSupported = shell === 'android';
