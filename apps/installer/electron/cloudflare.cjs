// Cloudflare Tunnel automático: o servidor fica numa máquina sem IP fixo (escritório ou casa) e as TVs
// chegam nele por https://SEU-DOMINIO sem abrir portas no roteador. Com um token de API da Cloudflare,
// o instalador cria (ou reaproveita) o túnel, aponta o domínio para ele e devolve o token que o
// cloudflared usa no servidor.
//
// Token de API: Cloudflare › Meu perfil › Tokens de API › Criar token, com
//   Conta › Cloudflare Tunnel › Editar   e   Zona › DNS › Editar (a zona do seu domínio).
// O domínio precisa estar na Cloudflare (servidores de nomes apontando para ela).

const API = 'https://api.cloudflare.com/client/v4';
/** Para onde o túnel manda: o Caddy deste servidor, só local, que separa mídias, loja e MCP. */
const ORIGEM = 'http://127.0.0.1:8080';

function client(apiToken, fetchImpl = fetch) {
  return async function cf(method, path, body) {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiToken}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = null;
    try { j = await res.json(); } catch { j = null; }
    if (!res.ok || !j?.success) {
      const msg = j?.errors?.map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) throw new Error(`A Cloudflare recusou o token (${msg}). Confira as permissões: Cloudflare Tunnel: Editar e DNS: Editar.`);
      throw new Error(`Cloudflare: ${msg}`);
    }
    return j.result;
  };
}

/** Zona do domínio: tenta "midias.loja.com.br", "loja.com.br", "com.br"… até achar a que está na conta. */
async function findZone(cf, hostname) {
  const parts = hostname.toLowerCase().split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const name = parts.slice(i).join('.');
    const zones = await cf('GET', `/zones?name=${encodeURIComponent(name)}`);
    if (zones?.length) return zones[0];
  }
  throw new Error(`O domínio de ${hostname} não está nesta conta da Cloudflare. Adicione o domínio na Cloudflare (e troque os servidores de nomes) antes.`);
}

const tunnelName = (name, hostname) => `vertice-${String(name || hostname).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'servidor'}`;

/**
 * Cria ou reaproveita o túnel deste servidor, liga o domínio a ele e devolve o token do cloudflared.
 * Pode rodar de novo quantas vezes quiser (o mesmo túnel, a mesma rota, o mesmo DNS).
 */
async function ensureTunnel({ apiToken, hostname, name, onLine = () => {}, fetchImpl = fetch, recreate = false }) {
  if (!apiToken) throw new Error('Informe o token de API da Cloudflare em Configuração (ou cole o token do túnel no servidor).');
  const cf = client(apiToken, fetchImpl);
  const zone = await findZone(cf, hostname);
  const account = zone.account?.id;
  if (!account) throw new Error('A Cloudflare não informou a conta da zona.');
  onLine(`Cloudflare: domínio ${zone.name} encontrado.`);

  const tname = tunnelName(name, hostname);
  const found = await cf('GET', `/accounts/${account}/cfd_tunnel?name=${encodeURIComponent(tname)}&is_deleted=false`);
  let tunnel = found?.[0];
  // Túnel com problema (token que não vale): apaga e cria de novo, com o mesmo nome e o mesmo domínio.
  if (tunnel && recreate) {
    try { await cf('DELETE', `/accounts/${account}/cfd_tunnel/${tunnel.id}/connections`); } catch { /* sem conexões */ }
    await cf('DELETE', `/accounts/${account}/cfd_tunnel/${tunnel.id}`);
    onLine(`Cloudflare: túnel ${tname} apagado para criar de novo.`);
    tunnel = null;
  }
  if (tunnel) onLine(`Cloudflare: reaproveitando o túnel ${tname}.`);
  else {
    tunnel = await cf('POST', `/accounts/${account}/cfd_tunnel`, { name: tname, config_src: 'cloudflare' });
    onLine(`Cloudflare: túnel ${tname} criado.`);
  }

  await cf('PUT', `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`, {
    config: {
      ingress: [
        { hostname, service: ORIGEM, originRequest: {} },
        { service: 'http_status:404' },
      ],
    },
  });
  onLine(`Cloudflare: ${hostname} → este servidor (${ORIGEM}).`);

  const alvo = `${tunnel.id}.cfargotunnel.com`;
  const records = await cf('GET', `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`);
  const outro = (records || []).find((r) => r.type !== 'CNAME');
  if (outro) throw new Error(`Já existe um registro ${outro.type} para ${hostname} (${outro.content}). Apague esse registro na Cloudflare e rode de novo: o túnel precisa de um CNAME nesse nome.`);
  const cname = (records || []).find((r) => r.type === 'CNAME');
  if (!cname) await cf('POST', `/zones/${zone.id}/dns_records`, { type: 'CNAME', name: hostname, content: alvo, proxied: true, comment: 'Vértice (túnel do servidor)' });
  else if (cname.content !== alvo || !cname.proxied) await cf('PUT', `/zones/${zone.id}/dns_records/${cname.id}`, { type: 'CNAME', name: hostname, content: alvo, proxied: true, comment: 'Vértice (túnel do servidor)' });
  onLine(`Cloudflare: DNS de ${hostname} apontando para o túnel.`);

  const token = tunnel.token || await cf('GET', `/accounts/${account}/cfd_tunnel/${tunnel.id}/token`);
  if (!token || typeof token !== 'string') throw new Error('A Cloudflare não devolveu o token do túnel.');
  return { token, tunnelId: tunnel.id, tunnelName: tname };
}

/**
 * Link que abre a criação do token na Cloudflare já com as permissões marcadas (Cloudflare Tunnel
 * Editar, DNS Editar e Zona Ler). A pessoa só confere e clica em "Criar token".
 */
const TOKEN_TEMPLATE_URL = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify([
  { key: 'argotunnel', type: 'edit' }, { key: 'dns', type: 'edit' }, { key: 'zone', type: 'read' },
]))}&accountId=*&zoneId=all&name=${encodeURIComponent('Vértice Servidor')}`;

/** Confere o token e lista os domínios da conta (para escolher o do servidor). */
async function listZones(apiToken, fetchImpl = fetch) {
  if (!apiToken) throw new Error('Cole o token da Cloudflare.');
  const cf = client(apiToken, fetchImpl);
  const zones = await cf('GET', '/zones?per_page=50&status=active');
  if (!zones?.length) throw new Error('O token funciona, mas não vê nenhum domínio ativo. Adicione o domínio na Cloudflare ou dê ao token acesso a todas as zonas.');
  return zones.map((z) => ({ id: z.id, name: z.name, account: z.account?.name || '' }));
}

/** O token do túnel colado à mão (painel Zero Trust › Redes › Túneis): só confere o formato. */
const validTunnelToken = (t) => /^[A-Za-z0-9+/=_-]{80,}$/.test(String(t || '').trim());

/** O token do túnel é um base64 de um JSON com a conta (a), o túnel (t) e o segredo (s). Token de API não serve. */
const tunnelTokenOk = (t) => { try { return /"t"\s*:/.test(Buffer.from(String(t || '').trim(), 'base64').toString('utf8')); } catch { return false; } };

module.exports = { tunnelTokenOk, ensureTunnel, tunnelName, validTunnelToken, listZones, TOKEN_TEMPLATE_URL, ORIGEM };
