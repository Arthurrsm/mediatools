# MediaTools para Windows

App para Windows que traz o MediaTools inteiro para o seu computador. As ferramentas **"Vídeo por link"** e **"Recortar por link"** passam a usar o [yt-dlp](https://github.com/yt-dlp/yt-dlp) e o [FFmpeg](https://ffmpeg.org) nativos, e com isso aceitam páginas do YouTube, Vimeo, TikTok, Instagram e outros sites. A comparação com a versão online está no [README principal](../README.md#duas-versões-online-e-app-para-windows).

**Baixar:** [página de Releases](https://github.com/Arthurrsm/mediatools/releases/latest) → `MediaTools-Setup-<versão>.exe`.

## Como funciona

- **Janela:** o programa (Electron) abre uma janela própria.
- **Servidor local:** um servidor interno (`servidor/server.mjs`) roda só em `127.0.0.1`, então não fica acessível na rede. Ele serve:
  - a versão estática do site (`servidor/mt`);
  - as rotas `/api/link/*`;
  - os downloads feitos com o yt-dlp.
- **Runtime JavaScript:** o próprio executável do programa, com `ELECTRON_RUN_AS_NODE=1`, roda o servidor. Ele também serve de runtime JavaScript para o yt-dlp, que precisa de um para o YouTube.
- **Atualização do yt-dlp:** ele se atualiza sozinho toda vez que o aplicativo abre (`yt-dlp -U`, feito pelo servidor local, com aviso nas ferramentas de link). Também dá para atualizar pelo menu **Ajuda → Atualizar o yt-dlp agora**.
- **Registros:** ficam em `%APPDATA%\MediaTools\logs\mediatools.log`, ou no menu **Ajuda → Abrir pasta de registros** (aperte Alt para mostrar o menu).
- **Isolamento do site:** o código que liga o yt-dlp às ferramentas (`overlay/LocalYtdlp.tsx`) só entra na cópia temporária usada para gerar `servidor/mt`. O site da Vercel não é alterado.

## Cookies (opcionais)

Se o YouTube ou outro site recusar o acesso sem login (por exemplo, "Sign in to confirm you're not a bot"), o servidor local primeiro tenta outros clientes do yt-dlp, sem cookies. Se nenhum funcionar, a tela do Processador de vídeos por link oferece adicionar os cookies do navegador: um arquivo `cookies.txt` (formato Netscape) ou o JSON exportado por extensões como Cookie-Editor, ou a leitura direta do navegador (`--cookies-from-browser`). Eles ficam em `%APPDATA%\mediatools-local\cookies.txt` (pasta de dados do aplicativo), nunca saem do computador e só são usados quando o site bloquear. Para remover, use "Cookies → Remover" na própria ferramenta.

## Gerar o instalador

Requisitos: Node.js 22, as dependências do MediaTools instaladas na raiz do repositório (`npm install`) e o [NSIS 3](https://nsis.sourceforge.io). No Linux, o NSIS se instala com `apt install nsis`.

Rode os comandos dentro de `desktop/`:

```bash
npm ci
```

```bash
npm run binarios
```

Esse comando baixa o yt-dlp e o FFmpeg oficiais para `servidor/bin`.

```bash
npm run mt
```

Esse comando gera `servidor/mt`, a versão estática do site com o yt-dlp nas ferramentas de link.

```bash
npm run pacote
```

Esse comando gera `dist/win-unpacked`, o programa pronto. Para testar sem instalar, rode `npm start`.

```bash
npm run instalador
```

Esse comando gera `dist/MediaTools-Setup-<versão>.exe` e `dist/latest.yml`, com o instalador NSIS padrão do electron-builder, em português:

- telas de boas-vindas, termos, escolha da pasta e conclusão;
- atalhos na Área de Trabalho e no menu Iniciar;
- entrada em "Aplicativos instalados";
- não pede administrador (instala em `%LOCALAPPDATA%\Programs\MediaTools`).

Os ajustes do MediaTools ficam em `build/instalador.nsh`. A versão vem do `package.json`.

### Numeração das versões

A versão (`package.json`) segue o padrão *maior.menor.correção*:

- **Correção** (1.1.0 → 1.1.1): correções de erros, sem novidades.
- **Menor** (1.1.x → 1.2.0): novidades importantes, como ferramentas ou abas novas. A correção volta a 0.
- **Maior** (1.x → 2.0.0): mudanças completas, como um redesign visual e de marca ou uma nova proposta para o site. Os outros dois números voltam a 0.

## Atualização do programa

Segue o modelo do Chrome, do Firefox e do VS Code, com o [electron-updater](https://www.electron.build/auto-update):

1. **Procura sozinho.** O app procura ao abrir e a cada 6 horas. Ele lê o `latest.yml` da última Release do GitHub, sem usar a API do GitHub, que limita as consultas.
2. **Baixa em segundo plano.** O botão do topo mostra "Baixando… %", e dá para continuar usando o programa enquanto isso.
3. **Baixa só o que mudou.** É o download diferencial: o app compara o mapa de blocos (`.blockmap`) do instalador novo com o do instalador que já está no computador e baixa só os pedaços diferentes, uma faixa por vez, porque o GitHub não aceita várias faixas numa só requisição. Numa medição entre duas versões reais, foram 2,5 MB em vez de 189 MB. Se algo falhar, ele baixa o instalador inteiro.
4. **Confere o arquivo.** O resultado é verificado pelo SHA-512 publicado no `latest.yml`.
5. **Instala quando você quiser.** Aparecem "Atualização pronta" e o botão "Reiniciar para atualizar". Reiniciar mostra o instalador com o progresso e abre o MediaTools de novo (`--updated --force-run`). Se você só fechar o programa, a atualização é instalada ao fechar, sem reabrir (`--updated`).

Proteções:

- Se alguém abrir o MediaTools enquanto o instalador troca os arquivos, o app fecha na hora, sem segurar nenhum arquivo. A janela do instalador mostra o progresso.
- Se a pasta `mt/` ainda não existir, o app mostra "Concluindo a instalação…" e espera.
- Ao sair, o app espera o servidor interno fechar.

O instalador é gerado com `differentialPackage`, que deixa os blocos estáveis entre versões, e a Release publica o `.exe`, o `.exe.blockmap` e o `latest.yml`.

O workflow `desktop-release.yml` testa num Windows, antes de publicar:

- a instalação da versão anterior;
- a atualização do jeito antigo (`/S`);
- o "Reiniciar para atualizar";
- a instalação ao fechar, que não deve reabrir o app;
- a atualização silenciosa.

## Componentes de terceiros

- **yt-dlp:** Unlicense. Baixado de <https://github.com/yt-dlp/yt-dlp/releases>.
- **FFmpeg:** GPL. Compilação "shared" de <https://github.com/yt-dlp/FFmpeg-Builds>. O código-fonte está disponível no mesmo endereço.
- **Electron:** MIT.

Use para conteúdo que você tem direito de baixar e respeite os termos de cada site.
