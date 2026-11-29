/**
 * VERA NO WHATSAPP: a mesma Vera do painel, por mensagem.
 *
 * Como liga:
 *  - a Vetta cadastra o número da Vera (platform/settings.veraWhatsApp) e o provedor no servidor;
 *  - o administrador da empresa liga em Empresa › Assistente de IA › Vera no WhatsApp;
 *  - cada pessoa liga o próprio WhatsApp em Meu perfil: o painel mostra um código ("VERA 123456") e a
 *    pessoa manda esse código para a Vera, do celular dela. Assim o servidor sabe que o número é dela
 *    (quem manda a mensagem é o próprio WhatsApp) e passa a falar com o papel que ela tem na empresa.
 *
 * Mídia enviada (foto ou vídeo) vai para a Biblioteca com um nome claro e a Vera pergunta onde passa.
 * Ações pedem confirmação: a Vera manda o resumo e a pessoa responde 1 (confirmar) ou 2 (cancelar).
 */

/** Configuração da empresa (company.assistant.whatsapp). */
export function normalizeVeraWhatsapp(a) {
  const w = a?.whatsapp || {};
  return { enabled: w.enabled === true, media: w.media !== false };
}

/** Só dígitos, com 55 na frente para números do Brasil (10 ou 11 dígitos). */
export function phoneKey(raw) {
  let d = String(raw || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 && d.length <= 15 ? d : '';
}

/** (81) 99999-0000 para mostrar. */
export function phoneLabel(raw) {
  const d = phoneKey(raw);
  if (!d) return String(raw || '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const n = d.slice(4);
    return `(${ddd}) ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
  }
  return `+${d}`;
}

/** Link do WhatsApp com a mensagem pronta. */
export const waLink = (phone, text = '') => `https://wa.me/${phoneKey(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

/** Código para ligar o número: 6 dígitos. */
export function newLinkCode(rand = Math.random) {
  return String(Math.floor(rand() * 900000) + 100000);
}
export const LINK_CODE_MINUTES = 15;
export const linkCodeText = (code) => `VERA ${code}`;

/** "VERA 123456" (com ou sem espaço, qualquer caixa) → "123456". */
export function linkCodeIn(text) {
  const m = /^\s*vera\s*[-:]?\s*(\d{6})\s*$/i.exec(String(text || ''));
  return m ? m[1] : null;
}

/** Resposta para a confirmação: 'yes', 'no' ou null (é outra coisa). */
export function confirmWord(text) {
  const t = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[!.?,;👍✅❌]/gu, ' ').trim();
  if (/^(1|sim|s|pode|pode sim|confirmo|confirmar|confirma|ok|okay|beleza|isso|manda|fechado|bora|positivo|sim pode|pode fazer)$/.test(t)) return 'yes';
  if (/^(2|nao|n|cancela|cancelar|cancelo|para|pare|deixa|deixa pra la|negativo|nao precisa)$/.test(t)) return 'no';
  return null;
}

/** Markdown leve da Vera para o WhatsApp: **negrito** → *negrito*, sem títulos nem crases triplas. */
export function waText(md) {
  return String(md || '')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/```[a-z]*\n?/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Mensagem recebida do provedor → { id, phone, name, text, media, fromMe, group } ou null.
 * media = { kind: 'image'|'video', mime, url?, base64?, caption?, fileName?, ref? } (ref = o que o
 * provedor precisa para baixar depois).
 * Provedores: Evolution API (evento messages.upsert), Z-API (ReceivedCallback), uazapi e um formato
 * próprio { from, text, media: { url, mime } }.
 */
export function parseInbound(body) {
  if (!body || typeof body !== 'object') return null;
  // Evolution API
  if (body.event && /messages[._]upsert/i.test(body.event) && body.data) {
    const d = Array.isArray(body.data) ? body.data[0] : body.data;
    const key = d?.key || {};
    const msg = d?.message || {};
    const jid = key.remoteJid || '';
    const img = msg.imageMessage;
    const vid = msg.videoMessage;
    const doc = msg.documentMessage || msg.documentWithCaptionMessage?.message?.documentMessage;
    const docKind = doc && /^image\//.test(doc.mimetype) ? 'image' : doc && /^video\//.test(doc.mimetype) ? 'video' : null;
    const m = img || vid || (docKind ? doc : null);
    return {
      id: key.id || '', phone: phoneKey(jid), name: d.pushName || '', fromMe: !!key.fromMe, group: /@g\.us$/.test(jid),
      text: (msg.conversation || msg.extendedTextMessage?.text || m?.caption || '').trim(),
      media: m ? {
        kind: img ? 'image' : vid ? 'video' : docKind, mime: m.mimetype || '', caption: m.caption || '', fileName: m.fileName || '',
        base64: typeof msg.base64 === 'string' ? msg.base64 : (typeof d.base64 === 'string' ? d.base64 : ''), ref: { key, message: msg },
      } : null,
    };
  }
  // Z-API
  if (body.type === 'ReceivedCallback' || (body.phone && (body.text || body.image || body.video) && 'fromMe' in body)) {
    const img = body.image;
    const vid = body.video;
    const m = img || vid;
    return {
      id: body.messageId || '', phone: phoneKey(body.phone), name: body.senderName || body.chatName || '', fromMe: !!body.fromMe, group: !!body.isGroup,
      text: (body.text?.message || m?.caption || '').trim(),
      media: m ? { kind: img ? 'image' : 'video', mime: m.mimeType || '', caption: m.caption || '', url: img?.imageUrl || vid?.videoUrl || '' } : null,
    };
  }
  // uazapi (webhook "messages")
  if (body.EventType === 'messages' && body.message) {
    const x = body.message;
    const kind = /image/i.test(x.messageType || x.mediaType || '') ? 'image' : /video/i.test(x.messageType || x.mediaType || '') ? 'video' : null;
    return {
      id: x.messageid || x.id || '', phone: phoneKey(x.sender || x.chatid), name: x.senderName || '', fromMe: !!x.fromMe, group: !!x.isGroup,
      text: String(x.text || x.content?.caption || '').trim(),
      media: kind ? { kind, mime: x.content?.mimetype || '', caption: x.content?.caption || '', url: x.content?.URL || x.fileURL || '', ref: { id: x.messageid || x.id } } : null,
    };
  }
  // Formato próprio
  if (body.from) {
    const kind = body.media && (/^image\//.test(body.media.mime) ? 'image' : /^video\//.test(body.media.mime) ? 'video' : null);
    return {
      id: String(body.id || ''), phone: phoneKey(body.from), name: body.name || '', fromMe: false, group: !!body.group,
      text: String(body.text || '').trim(),
      media: kind ? { kind, mime: body.media.mime, url: body.media.url || '', base64: body.media.base64 || '', caption: body.media.caption || '' } : null,
    };
  }
  return null;
}

/** Instruções extras da Vera quando a conversa é pelo WhatsApp. */
export function veraWhatsappPrompt({ companies = 1 } = {}) {
  return [
    'CANAL: WhatsApp. Mensagens bem curtas (até 4 linhas), sem tabelas. Negrito com *assim*. Listas com números, porque a pessoa responde com o número.',
    'Ações: chame a ferramenta da ação; o sistema manda o resumo e pede para a pessoa responder 1 (confirmar) ou 2 (cancelar). Não peça confirmação você mesma.',
    'Foto ou vídeo que a pessoa manda já entra na Biblioteca de mídias, com nome, e chega para você como [id:...]. Se ela disse em quais telas, use midia_nas_telas direto. Se não disse, pergunte em quais telas passa (ou se é só para guardar).',
    'Quando midia_nas_telas devolver a lista de blocos, mande a lista numerada e pergunte em qual entra. A resposta pode ser só o número.',
    'Não mostre tutorial na tela (mostrar_na_tela não existe aqui): explique onde fica no painel em uma frase.',
    ...(companies > 1 ? ['Esta pessoa está em mais de uma empresa: se ela pedir para trocar, diga para mandar "trocar empresa".'] : []),
  ].join('\n');
}

/** Textos fixos do canal (o servidor usa; ficam aqui para o painel mostrar iguais). */
export const VERA_WA_TEXT = {
  unknown: (panel) => `Oi! Eu sou a Vera, do Vértice. Este número ainda não está ligado a uma conta.\nPara falar comigo por aqui, entre no painel${panel ? ` (${panel})` : ''}, toque no seu nome › *Meu perfil* › *Vera no WhatsApp* e mande o código que aparecer.`,
  linked: (first, company) => `Pronto${first ? `, ${first}` : ''}! Seu WhatsApp está ligado à *${company}*. Pode me pedir em texto, mandar foto ou vídeo para as telas, e eu confirmo com você antes de mudar qualquer coisa.\nPara parar, desligue em Meu perfil › Vera no WhatsApp, no painel.`,
  badCode: 'Esse código não vale mais. Gere outro em Meu perfil › Vera no WhatsApp, no painel.',
  off: (company) => `A Vera no WhatsApp está desligada na *${company}*. Um administrador liga em Empresa › Assistente de IA.`,
  paused: 'Você desligou a Vera no WhatsApp. Para voltar, ligue em Meu perfil › Vera no WhatsApp, no painel.',
  blocked: 'A assinatura desta empresa está bloqueada. Fale com a Vetta Sistemas.',
  confirm: (summary, details = []) => [`*${summary}*`, ...details.map((d) => `• ${d}`), '', 'Responda *1* para confirmar ou *2* para cancelar.'].join('\n'),
  canceled: 'Cancelado. Nada foi mudado.',
  noMedia: 'Para mandar mídias por aqui você precisa ser editor ou administrador na empresa.',
  mediaOff: 'Receber mídias pelo WhatsApp está desligado nesta empresa.',
  tooBig: 'Esse arquivo passa do limite. Mande até 64 MB por aqui, ou envie pelo painel em Mídias.',
  noRoom: 'Sem espaço no plano para essa mídia. Exclua mídias antigas ou amplie o plano.',
  pickCompany: (list) => `Você está em mais de uma empresa. Com qual quer falar?\n${list.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
  limit: 'Chegamos no limite de mensagens de hoje. Amanhã libera de novo.',
  error: 'Não consegui agora. Tente de novo em instantes.',
};
