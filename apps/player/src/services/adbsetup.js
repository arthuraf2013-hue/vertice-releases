// Mensagens do botão "Liberar tudo de uma vez" (depurador da própria TV).
export const ADB_ASK = 'Conectando ao depurador da TV… Se aparecer "Permitir depuração?", marque "Sempre permitir" e escolha OK.';

export function adbMessage(r) {
  if (r?.ok) {
    const s = r.state || {};
    const falta = [!s.isDefault && 'tela inicial', !(s.canAutoOpen ?? s.canOverlay) && 'sobrepor'].filter(Boolean);
    return falta.length
      ? `Comandos enviados, mas a TV não aceitou: ${falta.join(' e ')}. Algumas TVs bloqueiam até pelo depurador.`
      : 'Pronto: o player é a tela inicial e está com as permissões liberadas.';
  }
  switch (r?.code) {
    case 'depuracao-desligada':
      return 'Ligue a depuração: Configurações › Sistema › Sobre › clique 7 vezes em "Build" (vira desenvolvedor); depois Opções do desenvolvedor › "Depuração USB" ligada. Volte e toque de novo.';
    case 'sem-rede':
      return 'A TV não aceitou a conexão do depurador. Em Opções do desenvolvedor, ligue "Depuração USB" e, se existir, "Depuração pela rede" / "ADB pela rede". Volte e toque de novo.';
    case 'sem-resposta':
      return 'Ninguém confirmou o "Permitir depuração?" na TV. Toque de novo e confirme com "Sempre permitir".';
    case 'recusado':
      return 'A TV recusou a depuração. Toque de novo e escolha "Permitir" (marque "Sempre permitir").';
    default:
      return r?.message || 'Não deu certo agora. Tente de novo.';
  }
}
