import { useState } from 'react';
import { BUSINESS_PROFILE_OPTIONS, businessProfile, APP_KINDS, VENUE_SEGMENTS } from '@vertice/shared';
import { Card, Button, Select, useToast, Chip } from '../ui/kit.jsx';
import { Icon } from '../ui/Icon.jsx';

/** Texto do roteiro para colar no WhatsApp ou levar na visita. */
export function salesScript(segment) {
  const p = businessProfile(segment);
  return [
    `*Vértice para ${p.label.toLowerCase()}*`,
    '',
    '*O que muda no seu negócio*',
    ...p.pitch.map((x) => `• ${x}`),
    '',
    '*Já vem pronto no painel*',
    ...p.blocks.map((b) => `• ${b.name}: ${b.notes}`),
    `• Letreiro: "${p.ticker}"`,
    '',
    'A Vera, nossa assistente, ensina o cadastro na tela, passo a passo, nos primeiros acessos.',
  ].join('\n');
}

/**
 * Kit de venda por ramo (console da Vetta): argumentos, perguntas para o cliente, o que mostrar na
 * demonstração e o que já vem pronto quando ele escolhe o perfil no painel.
 */
export function ConsoleSalesKit() {
  const toast = useToast();
  const [seg, setSeg] = useState('padaria');
  const p = businessProfile(seg);
  const v = VENUE_SEGMENTS[seg];
  const copy = async () => {
    try { await navigator.clipboard.writeText(salesScript(seg)); toast('Roteiro copiado: cole no WhatsApp do cliente.'); }
    catch { toast('Não deu para copiar; selecione o texto do roteiro.', 'offline'); }
  };
  return (
    <div className="vx-stack">
      <Card title="Kit de venda por ramo" icon="sparkles"
        actions={<Button variant="primary" icon="copy" onClick={copy}>Copiar roteiro para o WhatsApp</Button>}>
        <div className="vx-form-row">
          <Select label="Ramo do cliente" value={seg} onChange={(e) => setSeg(e.target.value)} options={BUSINESS_PROFILE_OPTIONS} />
          <p className="vx-help" style={{ alignSelf: 'end' }}>
            Movimento típico: {v?.visitors ? `${v.visitors.toLocaleString('pt-BR')} pessoas por dia` : '—'}, {v?.stayMin ? `${v.stayMin} min de permanência` : ''}. Quando o cliente escolhe este perfil no painel, os blocos e a grade abaixo são criados sozinhos.
          </p>
        </div>
        <div className="vx-profile-plan">
          <section>
            <h4><Icon name="megaphone" />O que falar</h4>
            <ul>{p.pitch.map((x) => <li key={x}><span>{x}</span></li>)}</ul>
            <h4><Icon name="eye" />O que mostrar na demonstração</h4>
            <p className="vx-help">{p.demo}</p>
          </section>
          <section>
            <h4><Icon name="question" />Perguntas para o cliente</h4>
            <ul>{p.questions.map((x) => <li key={x}><span>{x}</span></li>)}</ul>
          </section>
          <section>
            <h4><Icon name="playlist" />Já vem pronto</h4>
            <ul>{p.blocks.map((b) => <li key={b.key}><b>{b.name}</b><span>{b.notes}</span></li>)}</ul>
            <div className="vx-row vx-row-tight" style={{ flexWrap: 'wrap' }}>{p.apps.map((k) => <Chip key={k}>{APP_KINDS[k]?.label || k}</Chip>)}</div>
          </section>
        </div>
      </Card>
    </div>
  );
}
