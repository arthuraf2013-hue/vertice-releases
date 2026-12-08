// Vídeo automático com fotos: escolhe as fotos, escreve um título e o Vértice grava um vídeo com
// movimento suave (zoom e deslocamento), troca com fade e o texto por cima. Gravado no próprio
// navegador (canvas + MediaRecorder, WebM) e enviado para Mídias como um vídeo comum.
import { useEffect, useRef, useState } from 'react';
import { kenBurns } from '@vertice/shared';
import { useSession } from '../session.jsx';
import { uploadMedia } from '../data/mediaUpload.js';
import { Modal, Button, Input, Select, Segmented, MediaThumb } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

const FADE = 0.7;
const SIZES = { h: [1920, 1080], v: [1080, 1920] };

function loadImg(src) {
  return new Promise((ok, fail) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => ok(i);
    i.onerror = () => fail(new Error('Não deu para abrir uma das fotos.'));
    i.src = src;
  });
}

/** Desenha o quadro do instante t (s). */
function drawFrame(ctx, W, H, imgs, t, opt) {
  const per = opt.sec;
  const total = imgs.length * per;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const i = Math.min(imgs.length - 1, Math.floor(t / per));
  const layer = (k, alpha) => {
    const img = imgs[k];
    const local = (t - k * per) / per;
    const kb = kenBurns(k, Math.max(0, Math.min(1, local)));
    const cover = Math.max(W / img.width, H / img.height) * kb.scale;
    const w = img.width * cover; const h = img.height * cover;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (W - w) / 2 + kb.x * W, (H - h) / 2 + kb.y * H, w, h);
    ctx.globalAlpha = 1;
  };
  layer(i, 1);
  const into = t - (i + 1) * per + FADE;
  if (i + 1 < imgs.length && into > 0) layer(i + 1, Math.min(1, into / FADE));
  // Título e subtítulo numa faixa embaixo, com fundo escuro suave.
  if (opt.title || opt.sub) {
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.72)');
    ctx.fillStyle = g; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    const appear = Math.min(1, t / 0.8) * Math.min(1, (total - t) / 0.5);
    ctx.globalAlpha = Math.max(0, appear);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    const pad = W * 0.06;
    const ts = Math.round(Math.min(W, H) * 0.085);
    ctx.font = `800 ${ts}px Sora, Inter, sans-serif`;
    ctx.fillText(opt.title, pad, H - pad - (opt.sub ? ts * 0.9 : 0), W - pad * 2);
    if (opt.sub) {
      ctx.font = `500 ${Math.round(ts * 0.48)}px Inter, sans-serif`;
      ctx.fillStyle = opt.accent;
      ctx.fillText(opt.sub, pad, H - pad, W - pad * 2);
    }
    ctx.globalAlpha = 1;
  }
}

export function VideoFotosModal({ images, onClose, onDone }) {
  const { base, member } = useSession();
  const [sel, setSel] = useState([]);
  const [files, setFiles] = useState([]);
  const [title, setTitle] = useState('');
  const [sub, setSub] = useState('');
  const [sec, setSec] = useState('4');
  const [fmt, setFmt] = useState('h');
  const [accent, setAccent] = useState('#f5b301');
  const [prog, setProg] = useState(null);
  const [err, setErr] = useState('');
  const canvas = useRef(null);
  const inp = useRef(null);
  const stop = useRef(false);

  const fotos = [...sel.map((id) => images.find((m) => m.id === id)).filter(Boolean).map((m) => ({ key: m.id, src: m.url, name: m.name })), ...files];
  const total = fotos.length * Number(sec);
  const [W, H] = SIZES[fmt];

  // Prévia: primeiro quadro com o título.
  useEffect(() => {
    let alive = true;
    if (!fotos.length || !canvas.current || prog) return undefined;
    Promise.all(fotos.slice(0, 1).map((f) => loadImg(f.src))).then((imgs) => {
      if (!alive) return;
      const c = canvas.current; c.width = W / 4; c.height = H / 4;
      const ctx = c.getContext('2d'); ctx.save(); ctx.scale(0.25, 0.25);
      drawFrame(ctx, W, H, imgs, 1, { sec: Number(sec), title, sub, accent });
      ctx.restore();
    }).catch(() => {});
    return () => { alive = false; };
  }, [fotos.map((f) => f.key).join(','), title, sub, sec, fmt, accent]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(0, 20)));
  const addFiles = (list) => setFiles((f) => [...f, ...[...list].filter((x) => /^image\//.test(x.type)).map((x) => ({ key: `${x.name}-${x.size}`, src: URL.createObjectURL(x), name: x.name }))].slice(0, 20));

  const gravar = async () => {
    setErr(''); stop.current = false;
    if (typeof MediaRecorder === 'undefined') { setErr('Este navegador não grava vídeo. Use o Chrome ou o Edge.'); return; }
    try {
      setProg({ phase: 'Abrindo as fotos…', p: 0 });
      const imgs = await Promise.all(fotos.map((f) => loadImg(f.src)));
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      const opt = { sec: Number(sec), title: title.trim(), sub: sub.trim(), accent };
      drawFrame(ctx, W, H, imgs, 0, opt);
      const stream = c.captureStream(30);
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise((ok) => { rec.onstop = ok; });
      rec.start(1000);
      const t0 = performance.now();
      await new Promise((ok) => {
        const tick = () => {
          const t = (performance.now() - t0) / 1000;
          if (stop.current || t >= total) { ok(); return; }
          drawFrame(ctx, W, H, imgs, t, opt);
          setProg({ phase: `Gravando o vídeo… ${Math.round(t)} de ${total} s`, p: t / total });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      rec.stop();
      await done;
      if (stop.current) { setProg(null); return; }
      const name = `${(title.trim() || 'Vídeo com fotos').slice(0, 50)}.webm`;
      const file = new File([new Blob(chunks, { type: 'video/webm' })], name, { type: 'video/webm' });
      setProg({ phase: 'Enviando para Mídias…', p: 0 });
      const up = await uploadMedia({ base, file, actor: member?.name || '', onProgress: (p) => setProg({ phase: 'Enviando para Mídias…', p }), extra: { fromPhotos: fotos.length } });
      onDone(up);
    } catch (e) {
      setErr(e.message || 'Não deu para gravar o vídeo.');
      setProg(null);
    }
  };

  return (
    <Modal open onClose={() => { stop.current = true; onClose(); }} width={1040} icon="video" title="Vídeo com fotos"
      subtitle="Escolha as fotos e escreva o título. O vídeo sai com movimento suave e troca com fade, pronto para a playlist."
      footer={<><Button onClick={() => { stop.current = true; onClose(); }}>Cancelar</Button><Button variant="primary" icon="video" loading={!!prog} disabled={fotos.length < 2} onClick={gravar}>{fotos.length < 2 ? 'Escolha 2 fotos ou mais' : `Gerar vídeo de ${total} s`}</Button></>}>
      <div className="vx-vf">
        <div className="vx-vf-pick">
          <div className="vx-vf-bar">
            <b>{fotos.length} {fotos.length === 1 ? 'foto' : 'fotos'}</b>
            <Button size="sm" icon="upload" onClick={() => inp.current?.click()}>Enviar do computador</Button>
            <input ref={inp} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files || [])} />
          </div>
          <div className="vx-vf-grid">
            {files.map((f, i) => (
              <button key={f.key} type="button" className="vx-vf-item is-on" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} title="Tirar">
                <img src={f.src} alt="" /><span className="vx-vf-n">{sel.length + i + 1}</span>
              </button>
            ))}
            {images.map((m) => {
              const n = sel.indexOf(m.id);
              return (
                <button key={m.id} type="button" className={`vx-vf-item ${n >= 0 ? 'is-on' : ''}`} onClick={() => toggle(m.id)}>
                  <MediaThumb media={m} />{n >= 0 && <span className="vx-vf-n">{n + 1}</span>}
                </button>
              );
            })}
          </div>
          <p className="vx-help">Clique na ordem em que as fotos devem aparecer (até 20).</p>
        </div>
        <div className="vx-form">
          <Segmented label="Formato" value={fmt} onChange={setFmt} options={[{ value: 'h', label: 'TV deitada (16:9)' }, { value: 'v', label: 'TV em pé (9:16)' }]} />
          <div className={`vx-vf-prev is-${fmt}`}>{fotos.length ? <canvas ref={canvas} /> : <span className="vx-faint"><Icon name="image" /> Escolha as fotos</span>}</div>
          <Input label="Título (opcional)" value={title} maxLength={40} placeholder="Ex.: Nova coleção de verão" onChange={(e) => setTitle(e.target.value)} />
          <Input label="Subtítulo (opcional)" value={sub} maxLength={60} placeholder="Ex.: Na loja e pelo WhatsApp" onChange={(e) => setSub(e.target.value)} />
          <div className="vx-form-row">
            <Select label="Tempo de cada foto" value={sec} onChange={(e) => setSec(e.target.value)} options={['3', '4', '5', '6', '8'].map((v) => ({ value: v, label: `${v} s` }))} />
            <label className="vx-studio-color"><input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /><span>Cor do subtítulo</span></label>
          </div>
          {prog && (
            <div className="vx-vf-prog"><span>{prog.phase}</span><i style={{ width: `${Math.round(prog.p * 100)}%` }} /></div>
          )}
          {prog && <p className="vx-help">O vídeo grava em tempo real: deixe esta aba aberta até terminar.</p>}
          {err && <p className="vx-help vx-help-warn"><Icon name="alert" />{err}</p>}
        </div>
      </div>
    </Modal>
  );
}
