// Instala num servidor: Linux por SSH (envia o pacote e a configuração e roda o instalar.sh) ou este
// próprio Windows (extrai o pacote e roda o instalar.ps1). A saída vai linha a linha para a tela.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { buildFiles, linuxCommand, parseResult, sh } = require('./segredos.cjs');

/* ---------------- SSH (Linux) ---------------- */

function connect(server) {
  const { Client } = require('ssh2');
  return new Promise((resolve, reject) => {
    const c = new Client();
    let seen = null;
    const opts = {
      host: server.host.trim(), port: Number(server.port || 22), username: server.user.trim(), readyTimeout: 25_000, keepaliveInterval: 15_000,
      // Identidade do servidor: guarda na primeira vez; se mudar depois, para (pode ser outro servidor no lugar).
      hostVerifier: (key) => {
        seen = `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
        return !server.fingerprint || server.fingerprint === seen;
      },
    };
    if (server.auth === 'key') {
      opts.privateKey = fs.readFileSync(server.keyPath);
      if (server.passphrase) opts.passphrase = server.passphrase;
    } else opts.password = server.password;
    c.on('ready', () => resolve({ c, fingerprint: seen }));
    c.on('error', (e) => {
      if (server.fingerprint && seen && seen !== server.fingerprint) {
        reject(new Error(`A identidade do servidor mudou (era ${server.fingerprint}, agora ${seen}). Se você reinstalou o servidor, limpe a identidade salva e tente de novo.`));
      } else reject(new Error(friendlySsh(e)));
    });
    c.connect(opts);
  });
}

function friendlySsh(e) {
  const m = String(e?.message || e);
  if (/authentication/i.test(m)) return 'Usuário ou senha (ou chave) recusados pelo servidor.';
  if (/ECONNREFUSED/.test(m)) return 'O servidor recusou a conexão: confira a porta SSH.';
  if (/ETIMEDOUT|Timed out/i.test(m)) return 'O servidor não respondeu: confira o IP e se a porta SSH está liberada.';
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return 'Endereço do servidor não encontrado.';
  return m;
}

/** Roda um comando e manda cada linha para onLine. Com sudo, a senha vai pela entrada. */
function exec(c, cmd, { onLine = () => {}, sudoPassword = null } = {}) {
  return new Promise((resolve, reject) => {
    c.exec(cmd, { pty: false }, (err, stream) => {
      if (err) return reject(err);
      let all = '';
      let buf = '';
      const feed = (d) => {
        const t = d.toString('utf8');
        all += t;
        buf += t;
        const parts = buf.split(/\r?\n/);
        buf = parts.pop();
        for (const p of parts) onLine(p.replace(/\x1b\[[0-9;]*m/g, ''));
      };
      stream.on('data', feed);
      stream.stderr.on('data', feed);
      stream.on('close', (code) => {
        if (buf) onLine(buf);
        resolve({ code: code ?? 0, output: all });
      });
      if (sudoPassword != null) stream.write(`${sudoPassword}\n`);
      stream.end();
    });
  });
}

const sftpOf = (c) => new Promise((res, rej) => c.sftp((e, s) => (e ? rej(e) : res(s))));
const put = (sftp, local, remote) => new Promise((res, rej) => sftp.fastPut(local, remote, (e) => (e ? rej(e) : res())));
const write = (sftp, remote, data) => new Promise((res, rej) => sftp.writeFile(remote, data, { mode: 0o600 }, (e) => (e ? rej(e) : res())));

/** Comando com sudo quando o usuário não é root. */
function asRoot(server, cmd) {
  if (server.user.trim() === 'root') return { cmd: `bash -c ${sh(cmd)}`, sudoPassword: null };
  return { cmd: `sudo -S -p '' bash -c ${sh(cmd)}`, sudoPassword: server.sudoPassword || (server.auth === 'key' ? '' : server.password) || '' };
}

/** Testa a conexão e diz o que tem no servidor. */
async function testSsh(server) {
  const { c, fingerprint } = await connect(server);
  try {
    const r = await exec(c, 'id -u; . /etc/os-release 2>/dev/null; echo "$PRETTY_NAME"; cat /opt/vertice/VERSION 2>/dev/null || echo -; for s in vertice-midias vertice-alertas vertice-agente; do printf "%s=%s\\n" $s "$(systemctl is-active $s 2>/dev/null)"; done');
    const [uid, sistema, versao, ...svc] = r.output.trim().split('\n');
    return { ok: true, fingerprint, root: uid.trim() === '0', os: sistema, version: versao === '-' ? null : versao, services: Object.fromEntries(svc.map((l) => l.split('='))) };
  } finally { c.end(); }
}

async function installSsh({ server, cfg, mode, payload, onLine, tunnelToken = '' }) {
  onLine(`Conectando em ${server.user}@${server.host}:${server.port || 22}…`);
  const { c, fingerprint } = await connect(server);
  const dir = `/tmp/vertice-instalar-${Date.now().toString(36)}`;
  try {
    onLine(`Conectado. Identidade do servidor: ${fingerprint}`);
    await exec(c, `mkdir -m 700 -p ${sh(dir)}/segredos`);
    const sftp = await sftpOf(c);
    onLine(`Enviando o pacote do servidor (${(fs.statSync(payload).size / 1024).toFixed(0)} KB)…`);
    await put(sftp, payload, `${dir}/pacote.tgz`);
    const files = buildFiles(server, cfg, { tunnelToken });
    for (const [name, data] of Object.entries(files)) if (data) await write(sftp, `${dir}/segredos/${name}`, data);
    sftp.end();
    onLine('Configuração enviada. Rodando o instalador no servidor (pode levar alguns minutos na primeira vez)…');
    const run = asRoot(server, `${linuxCommand({ dir, server, cfg, mode })}; code=$?; rm -rf ${sh(dir)}; exit $code`);
    const r = await exec(c, run.cmd, { onLine, sudoPassword: run.sudoPassword });
    return { code: r.code, fingerprint, ...parseResult(r.output) };
  } finally {
    // Se algo deu errado antes do script, não deixa a configuração largada.
    await exec(c, `rm -rf ${sh(dir)}`).catch(() => {});
    c.end();
  }
}

/* ---------------- Este Windows ---------------- */

function runStreaming(cmd, args, onLine, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts });
    let all = '';
    let buf = '';
    const feed = (d) => {
      const t = d.toString('utf8');
      all += t;
      buf += t;
      const parts = buf.split(/\r?\n/);
      buf = parts.pop();
      for (const l of parts) onLine(l);
    };
    p.stdout.on('data', feed);
    p.stderr.on('data', feed);
    p.on('error', reject);
    p.on('close', (code) => { if (buf) onLine(buf); resolve({ code, output: all }); });
  });
}

async function installLocal({ server, cfg, mode, payload, onLine, tunnelToken = '' }) {
  if (process.platform !== 'win32') throw new Error('A instalação neste computador é só para Windows.');
  const dir = path.join(os.tmpdir(), `vertice-instalar-${Date.now().toString(36)}`);
  await fsp.mkdir(dir, { recursive: true });
  try {
    onLine('Extraindo o pacote do servidor…');
    // O tar do próprio Windows (10 1809+, 11 e Server 2019+). Pelo PATH poderia vir o tar do Git, que lê
    // "C:" do caminho como um computador remoto e falha.
    const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const tar = fs.existsSync(sysTar) ? sysTar : 'tar';
    await runStreaming(tar, ['-xzf', payload, '-C', dir], onLine);
    const root = path.join(dir, 'vertice-servidor');
    await fsp.mkdir(path.join(root, 'segredos'), { recursive: true });
    for (const [name, data] of Object.entries(buildFiles(server, cfg, { tunnelToken }))) if (data) await fsp.writeFile(path.join(root, 'segredos', name), data);
    const d = cfg.defaults || {};
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'deploy', 'windows', 'instalar.ps1'),
      '-Dominio', server.domain, '-Projeto', server.projectId || d.projectId || 'vertice-7ffa0', '-Nome', server.name];
    if (mode === 'config') args.push('-SoConfig');
    if (mode === 'atualizar') args.push('-Atualizar');
    if (d.agent === false) args.push('-SemAgente');
    if (server.access === 'tunel') args.push('-Tunel');
    onLine('Rodando o instalador do Windows…');
    const r = await runStreaming('powershell.exe', args, onLine);
    return { code: r.code, ...parseResult(r.output) };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { testSsh, installSsh, installLocal };
