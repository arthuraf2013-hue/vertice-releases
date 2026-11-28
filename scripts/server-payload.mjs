// Pacote do servidor do Vértice: o que o instalador .exe leva dentro e o que o agente baixa para se
// atualizar. Tem o servidor de mídias, o serviço de alertas (com o MCP da Vera e o agente), o pacote
// shared e os scripts de instalação para Linux e Windows Server.
//
//   node scripts/server-payload.mjs 0.3.9 dist-release [dono/repo] [notas]
//
// Gera dist-release/vertice-servidor-0.3.9.tgz e dist-release/server-update.json (versão, SHA-256,
// tamanho e os links: release, ramo updates pelo raw e jsDelivr).
import { mkdirSync, rmSync, cpSync, readdirSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [versao, saida = 'dist-release', repo = 'arthuraf2013-hue/vertice-releases', notas = ''] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(versao || '')) {
  console.error('Uso: node scripts/server-payload.mjs X.Y.Z pasta-de-saida [dono/repo] [notas]');
  process.exit(1);
}

const tmp = path.join(os.tmpdir(), `vertice-pacote-${Date.now()}`);
const base = path.join(tmp, 'vertice-servidor');
const copiar = (de, filtro = () => true) => {
  const origem = path.join(RAIZ, de);
  const destino = path.join(base, de);
  mkdirSync(destino, { recursive: true });
  for (const f of readdirSync(origem)) {
    const p = path.join(origem, f);
    if (statSync(p).isFile() && filtro(f)) cpSync(p, path.join(destino, f));
  }
};
const semTeste = (f) => !/\.test\.|emulator|^\.env$|package-lock/.test(f);

copiar('deploy/vps');
copiar('deploy/windows');
copiar('servers/media', (f) => semTeste(f) && /\.(js|json)$|^\.env\.example$/.test(f));
copiar('servers/worker', (f) => semTeste(f) && /\.(js|mjs|json)$|^\.env\.example$/.test(f));
copiar('packages/shared', (f) => f === 'package.json');
copiar('packages/shared/src', (f) => f.endsWith('.js') && semTeste(f));
writeFileSync(path.join(base, 'VERSION'), `${versao}\n`);
// Scripts do Linux sempre com LF (o pacote pode ser gerado no Windows).
for (const f of readdirSync(path.join(base, 'deploy/vps'))) {
  const p = path.join(base, 'deploy/vps', f);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
}

mkdirSync(saida, { recursive: true });
const arquivo = `vertice-servidor-${versao}.tgz`;
const destino = path.resolve(saida, arquivo);
if (existsSync(destino)) rmSync(destino);
// O arquivo vai pelo nome, rodando na própria pasta de saída: sem "C:" no -f, o tar do Git (GNU, que
// leria "C:" como host remoto) e o do Windows (bsdtar, que não conhece --force-local) funcionam igual.
execFileSync('tar', ['-czf', arquivo, '-C', tmp, 'vertice-servidor'], { stdio: 'inherit', cwd: path.dirname(destino) });
rmSync(tmp, { recursive: true, force: true });

const buf = readFileSync(destino);
const manifesto = {
  version: versao,
  file: arquivo,
  size: buf.length,
  sha256: createHash('sha256').update(buf).digest('hex'),
  date: new Date().toISOString(),
  notes: String(notas || '').split('\n')[0].slice(0, 300),
  urls: [
    `https://github.com/${repo}/releases/download/v${versao}/${arquivo}`,
    `https://raw.githubusercontent.com/${repo}/updates/${arquivo}`,
    `https://cdn.jsdelivr.net/gh/${repo}@updates/${arquivo}`,
  ],
};
writeFileSync(path.join(saida, 'server-update.json'), `${JSON.stringify(manifesto, null, 2)}\n`);
console.log(`${arquivo}: ${(buf.length / 1024).toFixed(0)} KB, sha256 ${manifesto.sha256.slice(0, 12)}…`);
