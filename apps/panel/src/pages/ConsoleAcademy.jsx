import { useEffect, useState } from 'react';
import { academySeries, academyProblems, seriesStats, normalizeSeries, newAcademyId, youtubeId, ACADEMY_LIMITS } from '@vertice/shared';
import { Card, Button, Input, Toggle, useToast, Loading } from '../ui/kit.jsx';
import { useDoc } from '../data/hooks.js';
import { api } from '../data/api.js';

/**
 * Console › Academia: a Vetta monta as séries de vídeos tutoriais por módulo (links do YouTube) e escolhe
 * o que fica publicado. O cliente vê só o que está publicado e tem vídeo, em Ajuda › Academia.
 */
export function ConsoleAcademy() {
  const doc = useDoc('platform/academy');
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (doc !== undefined && rows === null) setRows(academySeries(doc)); }, [doc, rows]);
  if (!rows) return <Loading />;

  const setSeries = (id, patch) => setRows((xs) => xs.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const setLesson = (sid, lid, patch) => setRows((xs) => xs.map((s) => (s.id !== sid ? s : { ...s, lessons: s.lessons.map((l) => (l.id === lid ? { ...l, ...patch } : l)) })));
  const move = (sid, lid, d) => setRows((xs) => xs.map((s) => {
    if (s.id !== sid) return s;
    const i = s.lessons.findIndex((l) => l.id === lid);
    const to = i + d;
    if (to < 0 || to >= s.lessons.length) return s;
    const next = [...s.lessons];
    [next[i], next[to]] = [next[to], next[i]];
    return { ...s, lessons: next };
  }));
  const problems = academyProblems(rows);
  const save = async () => {
    setBusy(true);
    try {
      await api.set('platform/academy', { series: rows.map(normalizeSeries) }, true);
      toast('Academia salva. Os clientes já veem as aulas publicadas.');
    } catch (e) { toast(e.message, 'offline'); } finally { setBusy(false); }
  };

  return (
    <div className="vx-acad-series">
      <Card title="Séries de vídeos tutoriais" icon="video"
        actions={<div className="vx-row vx-row-tight">
          <Button icon="plus" disabled={rows.length >= ACADEMY_LIMITS.series} onClick={() => setRows((xs) => [...xs, { id: newAcademyId('serie'), icon: 'video', title: '', lessons: [] }])}>Nova série</Button>
          <Button variant="primary" loading={busy} disabled={problems.length > 0} onClick={save}>Salvar</Button>
        </div>}>
        <p className="vx-help" style={{ marginTop: 0 }}>Cada série vira um cartão em Ajuda › Academia, no painel dos clientes. A aula só aparece para o cliente quando está <b>publicada</b> e tem o link de um vídeo do YouTube (pode ser "não listado").</p>
        {problems.length > 0 && <ul className="vx-help vx-help-warn">{problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul>}
      </Card>
      {rows.map((s) => {
        const st = seriesStats(s);
        return (
          <Card key={s.id} title={s.title || 'Série sem nome'} icon="video"
            actions={<div className="vx-acad-badges"><span className="vx-chip">{st.total} aulas</span><span className="vx-chip">{st.playable} no ar</span>
              <Button size="sm" variant="ghost" icon="trash" onClick={() => { if (window.confirm(`Remover a série "${s.title || 'sem nome'}" e suas ${st.total} aulas?`)) setRows((xs) => xs.filter((x) => x.id !== s.id)); }}>Remover série</Button></div>}>
            <Input label="Nome da série" value={s.title} maxLength={ACADEMY_LIMITS.title} onChange={(e) => setSeries(s.id, { title: e.target.value })} placeholder="Ex.: Telas e dispositivos" />
            {s.lessons.map((l, i) => (
              <div key={l.id} className="vx-acad-lesson">
                <Input label={`Aula ${i + 1}`} value={l.title} maxLength={ACADEMY_LIMITS.title} onChange={(e) => setLesson(s.id, l.id, { title: e.target.value })} />
                <Input label="Link do vídeo (YouTube)" value={l.url} onChange={(e) => setLesson(s.id, l.id, { url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…"
                  help={l.url ? (youtubeId(l.url) ? 'Vídeo reconhecido.' : 'Não é um link de vídeo do YouTube.') : 'Sem vídeo ainda.'} />
                <div className="vx-row vx-row-tight">
                  <Toggle label={l.published ? 'Publicado' : 'Rascunho'} checked={l.published} onChange={(v) => setLesson(s.id, l.id, { published: v })} />
                  <Button size="sm" variant="ghost" onClick={() => move(s.id, l.id, -1)} disabled={i === 0}>↑</Button>
                  <Button size="sm" variant="ghost" onClick={() => move(s.id, l.id, 1)} disabled={i === s.lessons.length - 1}>↓</Button>
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => setSeries(s.id, { lessons: s.lessons.filter((x) => x.id !== l.id) })}>Tirar</Button>
                </div>
              </div>
            ))}
            <div style={{ marginTop: 10 }}>
              <Button size="sm" icon="plus" disabled={s.lessons.length >= ACADEMY_LIMITS.lessons} onClick={() => setSeries(s.id, { lessons: [...s.lessons, { id: newAcademyId('aula'), title: '', url: '', published: false }] })}>Nova aula</Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
