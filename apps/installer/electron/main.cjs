// Vértice Servidor: instalador e central das instalações (Windows).
// Instala o servidor do Vértice numa VPS Linux (por SSH) ou neste Windows Server, transmite a mesma
// configuração para todos os servidores e mostra o que cada agente de atualização reporta.
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeConfig, validateServer, configWarnings } = require('./segredos.cjs');
const { testSsh, installSsh, installLocal } = require('./instalar.cjs');
const { createFirestore } = require('./firestore.cjs');
const { ensureTunnel, listZones, TOKEN_TEMPLATE_URL, tunnelTokenOk } = require('./cloudflare.cjs');
const { exportBundle, importBundle, mergeImported } = require('./clonar.cjs');

const STORE = () => path.join(app.getPath('userData'), 'instalador.dat');
const LOG_DIR = () => path.join(app.getPath('userData'), 'registros');
let win = null;

/* ---------- Configuração (com as senhas e chaves) guardada cifrada pelo Windows ---------- */
function loadConfig() {
  try {
    const raw = fs.readFileSync(STORE());
    const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    return normalizeConfig(JSON.parse(text));
  } catch {
    return normalizeConfig({});
  }
}
function saveConfig(cfg) {
  const text = JSON.stringify(normalizeConfig(cfg));
  fs.mkdirSync(path.dirname(STORE()), { recursive: true });
  fs.writeFileSync(STORE(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(text, 'utf8'));
  return true;
}

/** O pacote do servidor que vai dentro do instalador (resources/pacote). */
function payloadInfo() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'pacote') : path.join(__dirname, '..', 'resources');
  try {
    const man = JSON.parse(fs.readFileSync(path.join(dir, 'server-update.json'), 'utf8'));
    return { version: man.version, file: path.join(dir, man.file), sha256: man.sha256, date: man.date };
  } catch {
    return null;
  }
}

/*
 * Notebook antigo ou driver de vídeo ruim: o Chromium não abre a janela com aceleração de vídeo.
 * O instalador não precisa dela. E tudo o que acontece na abertura vai para um registro ao lado
 * do .exe (Vertice-Servidor-registro.txt), para descobrir o motivo quando a janela não aparece.
 */
app.disableHardwareAcceleration();
/*
 * Alguns Windows (visto no 11 24H2, notebook servidor) não deixam o Chromium abrir o processo da
 * placa de vídeo dentro do sandbox (launch-failed 18) e a janela nunca aparece. Sem GPU e com ela
 * dentro do processo principal não há esse processo para falhar. Se ainda assim um processo filho
 * não abrir, o instalador reabre sozinho sem o sandbox (uma vez) e lembra disso nas próximas.
 */
for (const sw of ['disable-gpu', 'disable-gpu-compositing', 'disable-gpu-sandbox', 'in-process-gpu']) app.commandLine.appendSwitch(sw);
const NO_SANDBOX_FLAG = path.join(app.getPath('userData'), 'sem-sandbox');
if (fs.existsSync(NO_SANDBOX_FLAG) || process.argv.includes('--no-sandbox')) app.commandLine.appendSwitch('no-sandbox');
let launchFails = 0;
let windowLoaded = false;
function relaunchWithoutSandbox(motivo) {
  if (process.argv.includes('--no-sandbox') || app.commandLine.hasSwitch('no-sandbox')) return;
  try { fs.mkdirSync(path.dirname(NO_SANDBOX_FLAG), { recursive: true }); fs.writeFileSync(NO_SANDBOX_FLAG, motivo); } catch { /* sem escrita */ }
  startLog('reabrindo sem o sandbox do Chromium:', motivo);
  // .exe portátil: reabre o próprio .exe (o extraído na pasta temporária é apagado ao sair).
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  app.relaunch(exe ? { execPath: exe, args: ['--no-sandbox'] } : { args: [...process.argv.slice(1), '--no-sandbox'] });
  app.exit(0);
}
const START_LOG = path.join(process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath), 'Vertice-Servidor-registro.txt');
function startLog(...a) {
  try { fs.appendFileSync(START_LOG, `${new Date().toISOString()} ${a.join(' ')}\r\n`); } catch { /* pasta sem escrita */ }
}
startLog('abrindo', `versão ${app.getVersion()}`, `Windows ${require('node:os').release()}`, process.arch, `memória ${Math.round(require('node:os').totalmem() / 1048576)} MB`);
process.on('uncaughtException', (e) => {
  startLog('ERRO', e.stack || e.message);
  try { dialog.showErrorBox('Vértice Servidor', `Não consegui abrir: ${e.message}\n\nO detalhe ficou em ${START_LOG}`); } catch { /* sem janela */ }
});
app.on('child-process-gone', (_e, d) => {
  startLog('processo filho caiu', d.type, d.reason, d.exitCode);
  if (d.reason === 'launch-failed' && !windowLoaded && ++launchFails >= 2) relaunchWithoutSandbox(`${d.type} launch-failed ${d.exitCode}`);
});
app.on('render-process-gone', (_e, _w, d) => startLog('tela caiu', d.reason, d.exitCode));

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

function createWindow() {
  // Tela pequena (notebook 1366×768): a janela cabe na área útil.
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, area.width), height: Math.min(820, area.height), minWidth: Math.min(980, area.width), minHeight: Math.min(640, area.height), title: 'Vértice Servidor',
    backgroundColor: '#f4f6f9', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.once('did-finish-load', () => { windowLoaded = true; startLog('janela aberta', app.commandLine.hasSwitch('no-sandbox') ? '(sem sandbox)' : ''); });
  // Janela que não carrega em 20 s também é sinal do mesmo problema.
  setTimeout(() => { if (!windowLoaded) relaunchWithoutSandbox('janela não carregou em 20 s'); }, 20000);
  win.webContents.on('did-fail-load', (_e, code, desc) => startLog('tela não carregou', code, desc));
  // Links externos abrem no navegador.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// Só uma janela: se o Windows já abriu o app, abrir de novo só traz a janela para a frente.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  // O app do servidor liga junto com o Windows (só instalado de verdade; o programa em desenvolvimento não mexe nisso).
  // Os serviços (mídias, túnel, alertas) já sobem sozinhos; o app aberto mostra o estado e as instalações.
  if (process.platform === 'win32' && app.isPackaged) {
    try { app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ['--iniciado-com-o-windows'] }); } catch (e) { startLog('inicio com o Windows', e.message); }
  }
  ipcMain.handle('cfg:load', () => loadConfig());
  ipcMain.handle('cfg:save', (_e, cfg) => saveConfig(cfg));
  ipcMain.handle('cfg:warnings', (_e, cfg) => configWarnings(normalizeConfig(cfg).defaults));
  ipcMain.handle('payload:info', () => payloadInfo());
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, hostname: require('node:os').hostname() }));

  ipcMain.handle('file:pick', async (_e, kind) => {
    const r = await dialog.showOpenDialog(win, kind === 'json'
      ? { title: 'Conta de serviço do Firebase', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] }
      : { title: 'Chave SSH', properties: ['openFile', 'showHiddenFiles'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    return kind === 'json' ? { path: p, text: fs.readFileSync(p, 'utf8') } : { path: p };
  });

  /*
   * Conta de serviço do Firebase sem procurar arquivo: o botão abre a página certa do console, a
   * pessoa clica em "Gerar nova chave privada" e o instalador acha o .json que caiu em Downloads
   * (ou na Área de Trabalho) sozinho. Só aceita JSON de conta de serviço do projeto escolhido.
   */
  ipcMain.handle('sa:find', (_e, { projectId, since = 0 } = {}) => {
    const dirs = [app.getPath('downloads'), app.getPath('desktop')];
    let best = null;
    for (const dir of dirs) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!/\.json$/i.test(n)) continue;
        const p = path.join(dir, n);
        let st;
        try { st = fs.statSync(p); } catch { continue; }
        if (!st.isFile() || st.size > 20000 || st.mtimeMs < since) continue;
        let j;
        try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { continue; }
        if (j?.type !== 'service_account' || !j.private_key || !j.client_email) continue;
        if (projectId && j.project_id !== projectId) continue;
        if (!best || st.mtimeMs > best.mtime) best = { path: p, text: JSON.stringify(j), email: j.client_email, project: j.project_id, mtime: st.mtimeMs };
      }
    }
    return best;
  });
  ipcMain.handle('sa:read', (_e, p) => {
    try {
      const j = JSON.parse(fs.readFileSync(String(p), 'utf8'));
      if (j?.type !== 'service_account' || !j.private_key) return { error: 'Esse arquivo não é a chave de uma conta de serviço do Firebase.' };
      return { text: JSON.stringify(j), email: j.client_email, project: j.project_id };
    } catch { return { error: 'Não consegui ler esse arquivo.' }; }
  });

  /* ---------- Cloudflare automática, chave do Gemini e clonar a configuração ---------- */
  ipcMain.handle('cf:template', () => { shell.openExternal(TOKEN_TEMPLATE_URL); return true; });
  ipcMain.handle('cf:zones', async (_e, token) => {
    try { return { zones: await listZones(String(token || '').trim()) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('open:url', (_e, url) => { if (/^https:\/\/(aistudio\.google\.com|dash\.cloudflare\.com|console\.firebase\.google\.com)\//.test(url)) shell.openExternal(url); return true; });
  ipcMain.handle('ai:test', async (_e, key) => {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': String(key || '').trim() }, signal: AbortSignal.timeout(15000) });
      if (r.ok) return { ok: true };
      return { ok: false, error: r.status === 400 || r.status === 403 ? 'O Google recusou essa chave. Confira se copiou inteira.' : `O Google respondeu ${r.status}.` };
    } catch (e) { return { ok: false, error: `Sem conexão com o Google (${e.message}).` }; }
  });
  ipcMain.handle('cfg:export', async (_e, password) => {
    try {
      const text = exportBundle(loadConfig(), password, { from: require('node:os').hostname() });
      const r = await dialog.showSaveDialog(win, { title: 'Salvar a configuração para clonar', defaultPath: `vertice-configuracao-${new Date().toISOString().slice(0, 10)}.vertice`, filters: [{ name: 'Configuração do Vértice', extensions: ['vertice'] }] });
      if (r.canceled || !r.filePath) return { canceled: true };
      fs.writeFileSync(r.filePath, text);
      return { ok: true, file: r.filePath };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('cfg:import', async (_e, password) => {
    try {
      const r = await dialog.showOpenDialog(win, { title: 'Abrir a configuração clonada', filters: [{ name: 'Configuração do Vértice', extensions: ['vertice'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      const incoming = importBundle(fs.readFileSync(r.filePaths[0], 'utf8'), password);
      const merged = mergeImported(loadConfig(), incoming);
      saveConfig(merged);
      return { ok: true, cfg: loadConfig(), servers: (incoming.servers || []).filter((s) => s.kind !== 'local').length };
    } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('ssh:test', async (_e, server) => {
    try { return await testSsh(server); } catch (e) { return { ok: false, error: e.message }; }
  });

  /** Instala, atualiza ou só transmite a configuração para os servidores escolhidos, um por vez. */
  ipcMain.handle('install:run', async (_e, { ids, mode }) => {
    const cfg = loadConfig();
    const payload = payloadInfo();
    if (!payload || !fs.existsSync(payload.file)) return { error: 'O pacote do servidor não está dentro do instalador. Gere o instalador de novo.' };
    fs.mkdirSync(LOG_DIR(), { recursive: true });
    const results = {};
    for (const id of ids) {
      const server0 = cfg.servers.find((s) => s.id === id);
      if (!server0) continue;
      const server = { ...server0 };
      // Campo "Token do túnel" preenchido com outra coisa (quase sempre o token de API da Cloudflare): corrige sozinho.
      const avisos = [];
      if (server.tunnelToken && !tunnelTokenOk(server.tunnelToken)) {
        const colado = String(server.tunnelToken).trim();
        avisos.push('Corrigindo sozinho: o "Token do túnel" deste servidor não é de túnel (parece o token de API da Cloudflare). Vou ignorá-lo e criar o túnel automaticamente.');
        if (!cfg.defaults.cloudflareToken && /^cfut_|^[A-Za-z0-9_-]{40}$/.test(colado)) {
          cfg.defaults.cloudflareToken = colado;
          avisos.push('Usei esse token como o token de API da Cloudflare (Configuração).');
          const fresh0 = loadConfig(); fresh0.defaults.cloudflareToken = colado;
          const s0 = fresh0.servers.find((x) => x.id === id); if (s0) s0.tunnelToken = '';
          saveConfig(fresh0);
        }
        server.tunnelToken = '';
      }
      const errs = validateServer(server, cfg.defaults);
      if (errs.length) {
        results[id] = { ok: false, error: errs.join(' ') };
        send('install:status', { id, status: 'falhou', error: errs.join(' ') });
        continue;
      }
      const logFile = path.join(LOG_DIR(), `${new Date().toISOString().replace(/[:.]/g, '-')}-${server.name.replace(/[^\w-]+/g, '_')}.log`);
      const out = fs.createWriteStream(logFile);
      const onLine = (line) => { out.write(`${line}\n`); send('install:log', { id, line }); };
      send('install:status', { id, status: 'rodando' });
      for (const a of avisos) onLine(a);
      try {
        /*
         * Tenta até 3 vezes. Entre uma e outra o instalador lê o que deu errado e corrige sozinho:
         *  - token do túnel inválido ou túnel quebrado → apaga o túnel na Cloudflare e cria de novo;
         *  - falha passageira (rede, serviço ainda subindo, arquivo preso) → espera e repete.
         */
        const visto = [];
        const registra = (line) => { visto.push(String(line)); if (visto.length > 400) visto.shift(); onLine(line); };
        let recreate = false;
        let r = null;
        for (let tentativa = 1; tentativa <= 3; tentativa++) {
          if (tentativa > 1) { visto.length = 0; await new Promise((res) => setTimeout(res, 15000)); }
          try {
            // Sem IP fixo: cria (ou reaproveita) o túnel da Cloudflare e liga o domínio a ele antes de instalar.
            let tunnelToken = '';
            if (server.access === 'tunel' && !server.tunnelToken && mode !== 'atualizar') {
              registra('Preparando o túnel da Cloudflare…');
              tunnelToken = String((await ensureTunnel({ apiToken: cfg.defaults.cloudflareToken, hostname: server.domain, name: server.name, onLine: registra, recreate })).token || '').trim();
              let tokOk = false;
              try { tokOk = /"t"\s*:/.test(Buffer.from(tunnelToken, 'base64').toString('utf8')); } catch { /* inválido */ }
              registra(`Cloudflare: token do túnel recebido (${tunnelToken.length} caracteres, formato ${tokOk ? 'ok' : 'INESPERADO'}).`);
              if (!tokOk && !recreate) { recreate = true; registra('Corrigindo sozinho: o token veio fora do formato; vou criar o túnel de novo.'); tentativa -= 1; continue; }
            }
            r = server.kind === 'local'
              ? await installLocal({ server, cfg, mode, payload: payload.file, onLine: registra, tunnelToken })
              : await installSsh({ server, cfg, mode, payload: payload.file, onLine: registra, tunnelToken });
          } catch (e) {
            if (/recusou o token|não está nesta conta|Já existe um registro|Informe o token/.test(e.message)) throw e; // não adianta repetir
            r = { code: 1, ok: false, erro: e.message };
            registra(`ERRO: ${e.message}`);
          }
          if (r.code === 0 && r.ok) break;
          const texto = visto.join('\n');
          if (r.code === 3) break; // o instalador voltou para a versão anterior de propósito
          if (tentativa === 3) break;
          if (/token do túnel|illegal base64|INVÁLIDO|tunnel token|Instalar o serviço do túnel/i.test(texto) && !recreate && server.access === 'tunel') {
            recreate = true;
            registra(`Corrigindo sozinho: o túnel da Cloudflare deu problema; vou apagar e criar de novo (tentativa ${tentativa + 1} de 3).`);
          } else {
            registra(`Corrigindo sozinho: tentando de novo em 15 segundos (tentativa ${tentativa + 1} de 3).`);
          }
        }
        const ok = r.code === 0 && r.ok;
        results[id] = { ok, version: r.version || null, https: !!r.https, code: r.code, log: logFile };
        // Guarda a identidade do servidor (primeira conexão) e o resultado.
        const fresh = loadConfig();
        const s = fresh.servers.find((x) => x.id === id);
        if (s) {
          if (r.fingerprint && !s.fingerprint) s.fingerprint = r.fingerprint;
          s.lastResult = { at: Date.now(), ok, version: r.version || null, https: !!r.https, mode, code: r.code };
          if (r.serverId) s.serverId = r.serverId;
          saveConfig(fresh);
        }
        send('install:status', { id, status: ok ? 'pronto' : r.code === 3 ? 'voltou' : 'falhou', result: results[id] });
      } catch (e) {
        onLine(`ERRO: ${e.message}`);
        results[id] = { ok: false, error: e.message, log: logFile };
        send('install:status', { id, status: 'falhou', error: e.message });
      } finally {
        out.end();
      }
    }
    return { results };
  });

  ipcMain.handle('log:open', (_e, file) => (file && file.startsWith(LOG_DIR()) ? shell.openPath(file) : null));

  /* ---------- Instalações (o que os agentes reportam) e configuração central ---------- */
  const fsOf = () => {
    const sa = loadConfig().defaults.serviceAccount;
    if (!sa) throw new Error('Escolha a conta de serviço do Firebase em Configuração.');
    return createFirestore(sa);
  };
  ipcMain.handle('fleet:list', async () => {
    try {
      const db = fsOf();
      const [servers, central] = await Promise.all([db.list('platformServers'), db.get('platformConfig/servers')]);
      return { servers, central: central || {}, projectId: db.projectId };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('fleet:central', async (_e, central) => {
    try { await fsOf().patch('platformConfig/servers', { ...central, updatedAt: new Date() }); return { ok: true }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('fleet:command', async (_e, { id, type }) => {
    try {
      await fsOf().patch(`platformServers/${id}`, { command: { id: crypto.randomUUID(), type, at: Date.now(), by: 'instalador' } });
      return { ok: true };
    } catch (e) { return { error: e.message }; }
  });

  createWindow();
});

app.on('window-all-closed', () => app.quit());
