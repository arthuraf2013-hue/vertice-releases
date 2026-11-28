// Prepara o instalador: o pacote do servidor (resources/) e o processo principal num arquivo só
// (dist-electron/), com o ssh2 dentro. A tela (dist/) é gerada pelo vite antes.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(AQUI, '..');
const { version } = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8'));

rmSync(path.join(APP, 'resources'), { recursive: true, force: true });
mkdirSync(path.join(APP, 'resources'), { recursive: true });
execFileSync(process.execPath, [path.resolve(APP, '../../scripts/server-payload.mjs'), version, path.join(APP, 'resources')], { stdio: 'inherit' });

for (const entry of ['main.cjs', 'preload.cjs']) {
  await build({
    entryPoints: [path.join(AQUI, entry)],
    outfile: path.join(APP, 'dist-electron', entry),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    // Partes nativas opcionais do ssh2: sem elas ele usa a criptografia do próprio Node.
    external: ['electron', 'cpu-features', '*.node'],
    logLevel: 'warning',
  });
}
console.log(`Instalador ${version} pronto para empacotar.`);
