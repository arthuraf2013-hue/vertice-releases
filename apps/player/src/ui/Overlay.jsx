// Sobreposição de tela: as camadas do painel (letreiro, aviso, logo, relógio) por cima de tudo.
// Um HTML só (overlayHtml) serve aqui e na janela do Android sobre outros apps; as regras de horário
// vão dentro dele, então a camada some sozinha no fim do período.
import { useEffect, useMemo } from 'react';
import { overlayHtml } from '@vertice/shared';
import { host } from '../services/host.js';

export function OverlayLayer({ layers, cache, cacheVersion }) {
  // Dentro do player a logo vem do cache do aparelho; sobre outro app, do servidor de mídias.
  const html = useMemo(() => overlayHtml(layers, { src: (img) => cache?.src?.(img) || img.url }), [layers, cache, cacheVersion]);
  const remoteHtml = useMemo(() => overlayHtml(layers.filter((o) => o.otherApps !== false)), [layers]);
  useEffect(() => {
    host.setOverlay(remoteHtml, layers.some((o) => o.otherApps !== false)).catch(() => {});
    return () => { host.setOverlay('', false).catch(() => {}); };
  }, [remoteHtml, layers]);
  return <iframe className="tv-sobreposicao" title="Sobreposição" srcDoc={html} sandbox="allow-scripts allow-same-origin" aria-hidden="true" tabIndex={-1} />;
}
