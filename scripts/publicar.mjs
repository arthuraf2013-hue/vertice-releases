#!/usr/bin/env node
// Publica TUDO numa ordem que não quebra quem está na versão antiga:
//
//   npm run publicar -- "o que mudou"          (no PC, na pasta do projeto)
//   npm run publicar -- --conferir             (só confere se as atualizações automáticas estão chegando)
//
// Passos:
//   1. Confere o projeto (sem alterações pendentes) e roda os testes.
//   2. Segredos do GitHub (com o GitHub CLI "gh" logado): manda a chave do APK, o .env do painel e o
//      do player direto dos arquivos, sem copiar e colar. Sem eles a versão sai sem APK e sem painel
//      para Windows (foi o que aconteceu na 0.3.7 e na 0.3.8).
//   3. Firebase: regras ANTES de tudo (o player novo manda campos que as regras antigas recusam) e o
//      painel web/site.
//   4. Leva o ramo atual para a main com um commit "release: …" e envia: o GitHub Actions gera o
//      player (Windows, APK e conteúdo Android), o painel para Windows e o pacote do servidor.
//   5. Espera a publicação e confere o que as TVs, os painéis e os servidores vão receber.
//
// Opções: --sem-testes, --sem-segredos, --sem-firebase, --sem-esperar, --conferir.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'arthuraf2013-hue/vertice-releases';
const CHAVE = path.join(RAIZ, 'apps/player/android/app/vertice-debug.keystore');
const CHAVE_CERTA = '6fe4b187e02fcfe4'; // começo do SHA-256 da chave que assina todos os APKs
const CANAIS = {
  player: [
    `https://github.com/${REPO}/releases/latest/download/player-update.json`,
    `https://raw.githubusercontent.com/${REPO}/updates/player-update.json`,
    `https://cdn.jsdelivr.net/gh/${REPO}@updates/player-update.json`,
  ],
  servidor: [
    `https://github.com/${REPO}/releases/latest/download/server-update.json`,
    `https://raw.githubusercontent.com/${REPO}/updates/server-update.json`,
  ],
};

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const notas = args.filter((a) => !a.startsWith('--')).join(' ').trim();
const win = process.platform === 'win32';

const cor = (c, t) => (process.stdout.isTTY ? `\x1b[${c}m${t}\x1b[0m` : t);
const passo = (t) => console.log(`\n${cor('1;34', '==')} ${cor('1', t)}`);
const ok = (t) => console.log(`${cor('32', '✔')} ${t}`);
const aviso = (t) => console.log(`${cor('33', '!')} ${t}`);
const parar = (t) => { console.error(`\n${cor('31', '✖')} ${t}`); process.exit(1); };

// git e gh são .exe: rodam sem shell, cada argumento chega inteiro (as notas com espaço e acento
// viram UM argumento). npm e npx no Windows são .cmd e só rodam com shell; os argumentos deles são
// fixos, então vão numa linha só (sem o aviso DEP0190 do Node).
function run(cmd, a, { input, quiet } = {}) {
  const viaShell = win && (cmd === 'npm' || cmd === 'npx');
  const stdio = input != null ? ['pipe', quiet ? 'pipe' : 'inherit', 'pipe'] : quiet ? 'pipe' : 'inherit';
  const r = viaShell
    ? spawnSync([cmd, ...a].join(' '), { cwd: RAIZ, stdio, shell: true, input, encoding: 'utf8' })
    : spawnSync(cmd, a, { cwd: RAIZ, stdio, input, encoding: 'utf8' });
  return { code: r.status ?? 1, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
}
const must = (cmd, a, msg) => { if (run(cmd, a).code !== 0) parar(msg); };
const git = (...a) => run('git', a, { quiet: true });

async function json(url) {
  try {
    const r = await fetch(`${url}?t=${Date.now()}`, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
const vc = (v) => { const [a = 0, b = 0, c = 0] = String(v || '').split('.').map(Number); return a * 10000 + b * 100 + c; };
const maior = (lista) => lista.filter(Boolean).sort((x, y) => vc(y.version) - vc(x.version))[0] || null;

/** O que está publicado agora e o que cada tipo de aparelho consegue puxar. */
async function conferir({ esperado } = {}) {
  const player = maior(await Promise.all(CANAIS.player.map(json)));
  const servidor = maior(await Promise.all(CANAIS.servidor.map(json)));
  const problemas = [];
  if (!player) { problemas.push('Nenhum endereço do player-update.json respondeu.'); return { player, servidor, problemas }; }
  console.log(`Publicado: player ${player.version} (${String(player.publishedAt || '').slice(0, 10)}), servidor ${servidor?.version || 'nenhum ainda'}.`);
  if (esperado && player.version !== esperado) problemas.push(`O player publicado é ${player.version}, esperava ${esperado}.`);
  const min = Number(player.web?.minNativeCode || 0);
  const apk = Number(player.android?.versionCode || 0);
  if (player.windows?.url) ok(`Player Windows: ${player.windows.version} (instala sozinho).`);
  else problemas.push('Sem instalador do Windows publicado.');
  if (player.web?.url && min <= Math.max(apk, 300)) ok(`TVs Android: conteúdo ${player.web.version} entra em silêncio em qualquer APK a partir do ${min}.`);
  else problemas.push(`TVs Android PRESAS: o conteúdo exige o APK ${min}, mas o APK mais novo publicado é ${apk || 'nenhum'}.`);
  if (apk) ok(`APK publicado: ${player.android.version} (oferecido em "Atualizar agora"; obrigatório só abaixo do ${min}).`);
  else aviso('Nenhum APK publicado no manifesto: recursos novos do Android (tarefas agendadas, sobreposição sobre outros apps) esperam o APK.');
  if (player.painel?.url) ok(`Painel para Windows: ${player.painel.version}.`);
  else aviso('Painel para Windows sem versão nova (falta o secret PAINEL_ENV no GitHub). O painel web segue normal.');
  if (servidor) ok(`Servidores com agente: ${servidor.version} na janela da madrugada (ou "Atualizar agora" no console da Vetta).`);
  else aviso('Sem pacote do servidor publicado ainda (sai na próxima versão).');
  return { player, servidor, problemas };
}

/* ---------------- só conferir ---------------- */
if (flag('--conferir')) {
  passo('Conferindo os canais de atualização');
  const { problemas } = await conferir();
  if (problemas.length) { problemas.forEach((p) => aviso(p)); process.exit(1); }
  ok('Tudo certo.');
  process.exit(0);
}

/* ---------------- 1. projeto ---------------- */
passo('1/5 Conferindo o projeto');
if (!notas) parar('Diga o que mudou: npm run publicar -- "Vera no cadastro, sobreposição, tarefas e audiência"');
const ramo = git('rev-parse', '--abbrev-ref', 'HEAD').out;
if (git('status', '--porcelain').out) parar('Há alterações sem commit. Faça o commit (ou guarde) e rode de novo.');
must('git', ['fetch', 'origin', 'main'], 'Não consegui buscar a main no GitHub (internet ou login do git).');
if (git('merge-base', '--is-ancestor', 'origin/main', 'HEAD').code !== 0) parar(`A main do GitHub tem commits que o ramo ${ramo} não tem. Rode "git merge origin/main" antes.`);
const antes = (await conferir())?.player?.version || null;
ok(`Ramo ${ramo}, ${git('rev-list', '--count', 'origin/main..HEAD').out} commits novos.`);
// Dependência nova (o package-lock mudou desde o último "npm install" daqui): instala antes de testar
// e compilar. Foi o que quebrou a 0.3.44 (fontes novas do painel sem estar em node_modules).
// O npm do Windows reescreve o package-lock (CRLF, "peer"): volta ao do git para não travar a ida à main.
const MARCA = path.join(RAIZ, 'node_modules/.vertice-lock');
const lockHash = () => createHash('sha256').update(readFileSync(path.join(RAIZ, 'package-lock.json'), 'utf8').replace(/\r/g, '')).digest('hex');
if (!existsSync(MARCA) || readFileSync(MARCA, 'utf8').trim() !== lockHash()) {
  passo('Instalando as dependências novas (npm install)');
  must('npm', ['install', '--no-audit', '--no-fund'], 'O "npm install" falhou (internet?). Rode de novo.');
  git('checkout', '--', 'package-lock.json');
  writeFileSync(MARCA, lockHash());
  ok('Dependências em dia.');
}
if (!flag('--sem-testes')) {
  passo('Testes');
  must('npm', ['test'], 'Os testes falharam: nada foi publicado.');
}

// O painel publicado usa o servidor de mídias do apps/panel/.env. Com "localhost", só funciona no PC
// de desenvolvimento: para os clientes, envio de mídia, Vera, audiência, QR e Loja não chegam a lugar nenhum.
{
  const envPainel = path.join(RAIZ, 'apps/panel/.env');
  const url = existsSync(envPainel) ? (readFileSync(envPainel, 'utf8').match(/^VITE_MEDIA_SERVER_URL=(.*)$/m)?.[1] || '').trim() : '';
  if (!url) aviso('apps/panel/.env sem VITE_MEDIA_SERVER_URL: o painel publicado fica sem servidor de mídias (Vera, envio de mídia, audiência).');
  else if (/localhost|127\.0\.0\.1/.test(url)) aviso(`apps/panel/.env aponta o servidor de mídias para ${url}: no painel publicado, Vera, envio de mídia, audiência, QR e Loja NÃO funcionam para ninguém. Troque pelo endereço do servidor central (ex.: https://midias.vettati.com.br).`);
}

/* ---------------- 2. segredos ---------------- */
passo('2/5 Segredos do GitHub (APK e painel)');
if (flag('--sem-segredos')) aviso('Pulado (--sem-segredos).');
else if (run('gh', ['auth', 'status'], { quiet: true }).code !== 0) {
  aviso('GitHub CLI não encontrado ou sem login. Sem ele a versão sairia de novo sem APK e sem painel para Windows.');
  aviso('Instale com "winget install GitHub.cli", FECHE e abra o terminal de novo, rode "gh auth login" e repita.');
  parar('Parei antes de publicar qualquer coisa. (Para publicar mesmo assim, só com o conteúdo das TVs: --sem-segredos)');
} else {
  const segredo = (nome, valor) => {
    const r = run('gh', ['secret', 'set', nome, '--repo', REPO], { input: valor, quiet: true });
    if (r.code === 0) ok(`${nome} atualizado.`); else parar(`${nome} não gravou: ${r.err || 'erro do gh'}. Nada foi publicado.`);
  };
  if (existsSync(CHAVE)) {
    const bytes = readFileSync(CHAVE);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (sha.startsWith(CHAVE_CERTA)) segredo('ANDROID_KEYSTORE_BASE64', bytes.toString('base64'));
    else aviso(`A chave em ${path.relative(RAIZ, CHAVE)} não é a que assina os APKs instalados (${sha.slice(0, 16)}). Não mandei.`);
  } else aviso(`Sem a chave do APK em ${path.relative(RAIZ, CHAVE)}: a versão sai sem APK novo.`);
  for (const [nome, arq] of [['PAINEL_ENV', 'apps/panel/.env'], ['PLAYER_ENV', 'apps/player/.env']]) {
    const p = path.join(RAIZ, arq);
    if (existsSync(p)) segredo(nome, readFileSync(p, 'utf8').replace(/\r/g, ''));
    else aviso(`Sem ${arq}: ${nome} não foi atualizado.`);
  }
}

/* ---------------- 3. firebase ---------------- */
passo('3/5 Firebase: regras primeiro, depois o painel web e o site');
if (flag('--sem-firebase')) aviso('Pulado (--sem-firebase). As regras PRECISAM ir antes do player novo.');
else {
  must('npx', ['firebase', 'deploy', '--only', 'firestore'], 'As regras não subiram (rode "npx firebase login" e repita). Nada mais foi publicado.');
  ok('Regras publicadas (aceitam o player antigo e o novo).');
  must('npm', ['run', 'deploy:hosting'], 'O painel web não subiu. As regras já estão no ar; corrija e rode de novo.');
  ok('Painel web e site publicados.');
}

/* ---------------- 4. release ---------------- */
passo('4/5 Publicando a versão (GitHub Actions)');
// Se algo falhar daqui em diante, volta para o ramo de trabalho (antes ficava parado na main).
const voltar = () => { if (ramo !== 'main') git('checkout', ramo); };
const deve = (cmd, a, msg) => { const r = run(cmd, a, { quiet: true }); if (r.code !== 0) { voltar(); parar(`${msg}\n${r.err || r.out}`); } return r; };
if (ramo !== 'main') deve('git', ['checkout', 'main'], 'Não consegui ir para a main.');
deve('git', ['merge', '--ff-only', 'origin/main'], 'A main local não acompanha a do GitHub.');
if (ramo !== 'main') deve('git', ['merge', '--ff-only', ramo], `Não deu para levar ${ramo} para a main sem merge manual.`);
deve('git', ['commit', '--allow-empty', '-m', `release: ${notas}`], 'O commit de release não foi criado.');
deve('git', ['push', 'origin', 'main'], 'O push para a main falhou (login do git).');
voltar();
ok(`Enviado. Acompanhe em https://github.com/${REPO}/actions`);

/* ---------------- 5. conferir ---------------- */
passo('5/5 Esperando a publicação e conferindo as atualizações automáticas');
if (flag('--sem-esperar')) { aviso('Pulado. Depois rode: npm run publicar -- --conferir'); process.exit(0); }
let r = null;
for (let i = 0; i < 40; i++) {
  await new Promise((ok2) => setTimeout(ok2, 30_000));
  const p = maior(await Promise.all(CANAIS.player.map(json)));
  process.stdout.write(`\r  ${i * 30 + 30} s: publicado ${p?.version || '?'} (antes ${antes || '?'})   `);
  if (p && antes && vc(p.version) > vc(antes)) { console.log(); r = await conferir({ esperado: p.version }); break; }
}
if (!r) parar(`Em 20 minutos a versão nova não apareceu. Veja o que falhou em https://github.com/${REPO}/actions`);
if (r.problemas.length) { r.problemas.forEach((p) => aviso(p)); process.exit(1); }

console.log(`
${cor('1;32', 'Pronto.')} Quem recebe o quê, sem ninguém ir até a loja:
  • TVs Android (até as presas na 0.3.6): o conteúdo novo entra em até 1 hora, em silêncio.
    O APK novo (tarefas agendadas e sobreposição por cima de outros apps) instala com "Atualizar agora"
    na tela, pelo painel (Telas › tela › Atualizar agora) ou pelo menu do operador.
  • Player Windows: instala sozinho em até 1 hora.
  • Painel web: já está no ar (recarregue a página). Painel para Windows: avisa e instala ao reiniciar.
  • Servidores com o agente: atualizam na janela da madrugada, ou já, em Console da Vetta › Servidores.
  • Servidor antigo (instalado antes do agente), uma vez só, no próprio servidor:
      curl -fsSL https://raw.githubusercontent.com/${REPO}/main/deploy/vps/atualizar.sh | sudo bash
`);
