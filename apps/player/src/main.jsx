import { createRoot } from 'react-dom/client';
import '@vertice/shared/styles/fonts.css';
import '@vertice/shared/styles/tokens.css';
import '@vertice/shared/apps.css';
import './styles.css';
import { App } from './App.jsx';
import { captureErrors } from './services/diagnostics.js';

// Guarda os últimos avisos para o diagnóstico (menu do operador e painel).
captureErrors();

// Sem StrictMode de propósito: em desenvolvimento ele monta duas vezes e criaria dois pareamentos.
createRoot(document.getElementById('root')).render(<App />);

// Player travado é pior que player reiniciado: recarrega só se a tela não chegou a montar (quebra
// de vez). Erro num app ou numa mídia não recarrega mais (isso fazia "Preparando a tela" voltar em
// ciclo); erros repetidos ficam com o vigia (watchdog), que tem limite.
window.addEventListener('error', (e) => {
  console.error('[vx] erro', e.error || e.message);
  setTimeout(() => {
    if (document.querySelector('.tv-root')) return;
    try { localStorage.setItem('vx:reload:last', JSON.stringify({ at: Date.now(), motivo: `tela não abriu: ${String(e.message || e.error || '').slice(0, 160)}` })); } catch { /* sem espaço */ }
    location.reload();
  }, 15_000);
});
