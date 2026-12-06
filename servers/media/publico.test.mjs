// Teste do servidor de mídias: foto do público (Foto no telão) e IA sem chave. `npm run test:midias`
import { spawn } from 'node:child_process';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-vertice/databases/(default)/documents';
const admin = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const put = (p, fields) => fetch(`${FS}/${p}`, { method: 'PATCH', headers: admin, body: JSON.stringify({ fields }) }).then((r) => r.status);
// OpenStreetMap (Overpass) de mentira para a audiência: conta 42 comércios e uma avenida.
const http = await import('node:http');
// Densidade: o modo controla o falso Overpass (inteira recusada → partes; ou tudo fora do ar).
let densMode = 'partes';
let densHits = 0;
const overpass = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const q = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' '));
  if (q.includes('out center')) {
    densHits++;
    if (densMode === 'fora') { res.writeHead(504); return res.end('Gateway Timeout'); }
    const m = /\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/.exec(q).slice(1).map(Number);
    if (m[2] - m[0] > 0.03) { res.writeHead(429); return res.end('Too Many Requests'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ elements: [{ type: 'node', lat: (m[0] + m[2]) / 2, lon: (m[1] + m[3]) / 2, tags: { shop: 'x' } }, { type: 'node', lat: m[0], lon: m[1], tags: { highway: 'bus_stop' } }] }));
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  const counts = [42, 9, 2, 0, 1, 15, 4, 3].map((n) => ({ type: 'count', tags: { total: String(n) } }));
  res.end(JSON.stringify({ elements: [...counts, { type: 'way', tags: { highway: 'primary', name: 'Av. Teste' } }] }));
}).listen(8791);
await (await import('node:fs/promises')).rm((await import('node:os')).tmpdir() + '/vx-midias-teste/.densidade', { recursive: true, force: true });
const srv = spawn('node', [new URL('./server.js', import.meta.url).pathname], { env: { ...process.env, OVERPASS_URL: 'http://127.0.0.1:8791/api/interpreter', DENSITY_URLS: 'http://127.0.0.1:8791/api/interpreter,http://127.0.0.1:8791/api/interpreter', ANTHROPIC_API_KEY: '', FIREBASE_PROJECT_ID: 'demo-vertice', DATA_DIR: (await import('node:os')).tmpdir() + '/vx-midias-teste', PORT: '8790', PUBLIC_URL: 'http://m.local', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1200));
let ok = true;
const check = (name, cond) => { console.log(cond ? '✔' : '✗', name); ok = ok && cond; };
try {
  await put('companies/c1/commentBoards/b1', { title: { stringValue: 'F' }, open: { booleanValue: true }, kind: { stringValue: 'photos' } });
  await put('companies/c1/commentBoards/b2', { title: { stringValue: 'F' }, open: { booleanValue: false }, kind: { stringValue: 'photos' } });
  await put('companies/c1/commentBoards/b3', { title: { stringValue: 'T' }, open: { booleanValue: true } });
  const su = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).json();
  const tok = su.idToken;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 1)]);
  const up = (b, name, body = jpeg, type = 'image/jpeg', t = tok) => fetch(`http://127.0.0.1:8790/v1/public/c1/${b}/${name}`, { method: 'PUT', body, headers: { Authorization: `Bearer ${t}`, 'Content-Type': type } });
  let r = await up('b1', 'abc-1.jpg');
  const j = await r.json();
  check(`foto aceita (201) com link do mural: ${j.url}`, r.status === 201 && /\/m\/c1\/p-b1-abc-1\.jpg$/.test(j.url));
  check('arquivo baixa pelo /m', (await fetch(`http://127.0.0.1:8790${new URL(j.url).pathname}`)).status === 200);
  check('não-JPEG recusado (415)', (await up('b1', 'x.jpg', Buffer.from('<svg/>'))).status === 415);
  check('mural fechado recusa (403)', (await up('b2', 'y.jpg')).status === 403);
  check('mural de texto recusa (404)', (await up('b3', 'z.jpg')).status === 404);
  check('sem login recusa (401)', (await up('b1', 'w.jpg', jpeg, 'image/jpeg', 'x.y.z')).status === 401);
  await up('b1', 'abc-2.jpg'); await up('b1', 'abc-3.jpg');
  check('4ª foto em 10 min recusada (429)', (await up('b1', 'abc-4.jpg')).status === 429);
  const ai = await fetch('http://127.0.0.1:8790/v1/ai/c1/texto', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: '{}' });
  check('IA sem chave: 503 com aviso', ai.status === 503);
  // Audiência: só quem edita na empresa; sem localização, 400; com localização, o entorno do OpenStreetMap.
  const aud = (body, t = tok) => fetch('http://127.0.0.1:8790/v1/audiencia/c1', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const su2 = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).json();
  check('audiência sem fazer parte da empresa: 403', (await aud({ lat: -8.06, lon: -34.88 }, su2.idToken)).status === 403);
  await put(`companies/c1/members/${su.localId}`, { role: { stringValue: 'editor' } });
  check('audiência sem localização: 400', (await aud({ setup: { placement: 'caixa' } })).status === 400);
  r = await aud({ lat: -8.0631, lon: -34.8711, name: 'Caixa', setup: { segment: 'farmacia', placement: 'caixa' } });
  const a = await r.json();
  check(`audiência: entorno contado (${a.poi?.shops} comércios, ${a.poi?.road}), sem IA sem chave`, r.status === 200 && a.poi?.shops === 42 && a.poi?.road === 'primary' && a.ai === null && a.sources?.osm === true);
  // Densidade: qualquer membro; área inteira recusada → mede em 4 partes; depois vem do disco;
  // com o OpenStreetMap fora do ar, devolve a última medição guardada.
  const dens = (bbox, t = tok) => fetch('http://127.0.0.1:8790/v1/densidade/c1', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox }) });
  const area = [-8.08, -34.92, -8.04, -34.88];
  check('densidade sem fazer parte da empresa: 403', (await dens(area, su2.idToken)).status === 403);
  check('densidade com área grande demais: 400', (await dens([-8.3, -35.1, -7.9, -34.7])).status === 400);
  r = await dens(area);
  const d1 = await r.json();
  check(`densidade: inteira recusada, medida em 4 partes (${d1.n} pontos, src ${d1.src})`, r.status === 200 && d1.n === 8 && d1.partial === 0 && d1.src === 'osm' && typeof d1.pts === 'string');
  const hits = densHits;
  const d2 = await (await dens(area)).json();
  check('densidade: segunda vez vem do disco, sem consultar', d2.src === 'servidor' && d2.n === 8 && densHits === hits);
  densMode = 'fora';
  const outra = [-8.02, -34.92, -8.0, -34.9];
  check('densidade: fora do ar e nada guardado → 503', (await dens(outra)).status === 503);
  const fsx = await import('node:fs/promises');
  const fp = (await import('node:os')).tmpdir() + '/vx-midias-teste/.densidade/m8p08_m34p92_m8p04_m34p88.json';
  const old = JSON.parse(await fsx.readFile(fp, 'utf8')); old.at = Date.now() - 30 * 86400_000; await fsx.writeFile(fp, JSON.stringify(old));
  const d3 = await (await dens(area)).json();
  check('densidade: fora do ar → última medição guardada (antiga)', d3.stale === true && d3.n === 8);
} finally { srv.kill(); overpass.close(); }
process.exit(ok ? 0 : 1);
