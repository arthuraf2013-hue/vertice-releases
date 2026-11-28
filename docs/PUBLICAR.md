# Publicar uma versão (e conferir as atualizações automáticas)

## O comando

No PC, na pasta do projeto, no ramo com as novidades:

```
npm run publicar -- "Vera no cadastro, sobreposição, tarefas agendadas e audiência"
```

Ele faz tudo, nesta ordem, e para no primeiro erro sem publicar pela metade:

1. **Confere o projeto:**
   - sem alterações pendentes;
   - a main do GitHub já está dentro do ramo atual;
   - roda `npm test`.
2. **Segredos do GitHub** (precisa do GitHub CLI logado: `winget install GitHub.cli`, fechar e abrir o terminal, `gh auth login`). Sem o `gh`, o comando **para aqui**, antes de publicar qualquer coisa, para a versão não sair de novo sem APK. Manda direto dos arquivos do PC, sem copiar e colar:

   | Secret | De onde vem |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | `apps/player/android/app/vertice-debug.keystore`. Só manda se for a chave certa (SHA-256 começando em `6fe4b187e02fcfe4`). |
   | `PAINEL_ENV` | `apps/panel/.env` |
   | `PLAYER_ENV` | `apps/player/.env` |
3. **Firebase, nesta ordem:**
   - as **regras** primeiro: o player novo manda campos (`away`, `apps`) que as regras antigas recusariam;
   - depois o painel web e o site.

   As regras novas aceitam o player antigo e o novo.
4. **Leva o ramo para a main** com o commit `release: …` e dá push. O GitHub Actions gera:
   - o player para Windows;
   - o APK e o pacote de conteúdo das TVs Android;
   - o painel para Windows;
   - o pacote do servidor (`server-update.json`).
5. **Espera a publicação** (até 20 min) e confere o que cada aparelho vai receber.

Se falhar na etapa 4, ele volta sozinho para o ramo de trabalho. Pode rodar de novo a partir da main ou do ramo.

Opções: `--sem-testes`, `--sem-segredos`, `--sem-firebase` (só se as regras já estiverem no ar), `--sem-esperar`.

Só conferir, sem publicar nada:

```
npm run publicar -- --conferir
```

## Quem recebe o quê, sozinho

| Onde | Como atualiza |
|---|---|
| TV Android | **Conteúdo:** entra em silêncio em até 1 h, em qualquer APK a partir do mínimo declarado.<br>**APK novo:** instala quando alguém pede "Atualizar agora" (painel › Telas › tela, ou menu do operador). É obrigatório só se o aparelho estiver abaixo do mínimo. |
| Player Windows | Baixa o instalador e instala sozinho (até 1 h). |
| Painel web | Na hora (Firebase Hosting). |
| Painel para Windows | Avisa e instala ao reiniciar, se a versão saiu com `PAINEL_ENV`. |
| Servidor com agente | Na janela da madrugada (02:00–05:00), ou "Atualizar agora" em Console da Vetta › Servidores. |
| Servidor antigo (sem agente) | Uma vez só, no servidor (comando abaixo). Depois o agente cuida. |

Servidor antigo:

```
curl -fsSL https://raw.githubusercontent.com/arthuraf2013-hue/vertice-releases/main/deploy/vps/atualizar.sh | sudo bash
```

O `atualizar.sh`:
- lê o `server-update.json` nos três endereços e baixa o pacote conferindo o SHA-256;
- roda o instalador em modo atualização;
- reconhece a instalação antiga sem `servidor.conf` e lê o domínio e o projeto do `/etc/vertice/midias.env`;
- instala o agente e volta para a versão anterior se o servidor de mídias não subir.

## O que estava errado (28/11/2026)

- **TVs Android presas na 0.3.6:**
  - A 0.3.7 mudou a parte nativa (só a recuperação de travamento no `MainActivity`), e o manifesto passou a exigir o APK 307 (`minNativeCode`).
  - O APK não saiu nem na 0.3.7 nem na 0.3.8: o secret `ANDROID_KEYSTORE_BASE64` não abria a chave.
  - Resultado: as TVs com o APK 0.3.0 (instalado à mão) não aceitavam o conteúdo 0.3.7/0.3.8 e não tinham APK para instalar.
- **Painel para Windows** nunca saiu: faltava o secret `PAINEL_ENV`.
- **Servidores:** o pacote do servidor e o agente ainda não tinham sido publicados.

## O que mudou para não acontecer de novo

- **Mínimo do APK é declarado** (`scripts/player-manifest.mjs`):
  - O conteúdo exige o APK de `apps/player/package.json` › `vertice.minNativeVersion` (hoje 0.3.0).
  - Suba esse número só quando o conteúdo passar a depender de algo novo do APK. O código novo chama o nativo com proteção: num APK antigo, tarefas agendadas e sobreposição sobre outros apps só não funcionam.
  - O mínimo nunca fica acima do APK mais novo que está publicado. Sem APK novo, o piso fica no que existe, e o workflow avisa.
  - Com isso, a próxima versão sai com mínimo 300, e as TVs presas, mesmo com o atualizador antigo, voltam a receber o conteúdo.
- **APK opcional** (`planUpdate`): um APK mais novo que não é obrigatório fica oferecido e instala quando alguém pede "Atualizar agora". O conteúdo nunca espera por ele.
- **Conferência antes e depois** (`npm run publicar -- --conferir`): avisa TV presa, falta de APK, de painel e de pacote do servidor.
- **Segredos pelo GitHub CLI**, direto dos arquivos: sem colar texto no site, que era o que corrompia a chave.
