# MediaTools

Plataforma web de ferramentas multimídia (vídeo, áudio, legendas, imagem, análise e links) com **processamento local no navegador**. Ela foi pensada para rodar no **plano Hobby da Vercel com custo zero**: não usa servidores pagos, filas, banco de dados nem APIs pagas.

- 35 ferramentas, cada uma com rota própria, upload, configurações, progresso, resultado e download.
- O processamento roda no dispositivo do usuário: FFmpeg.wasm, Whisper (Transformers.js), Web Workers, Canvas e Web Audio API. Os arquivos **não são enviados** para servidores.
- O servidor só faz duas coisas leves: ler metadados de links (`/api/link/info`) e servir um proxy em pedaços de 4 MB para links diretos sem CORS (`/api/link/proxy`). Os dois têm proteção contra SSRF e rate limiting.
- Tema escuro por padrão, com alternância para o claro. Toda a identidade visual sai de tokens CSS (veja "Identidade visual").

O planejamento técnico, os limites da Vercel e a matriz de viabilidade completa estão em [docs/PLANEJAMENTO.md](docs/PLANEJAMENTO.md).

---

## Requisitos

- **Node.js 20.9 ou superior** (recomendado: 22 LTS)
- npm 10+
- Um navegador moderno (Chrome, Edge, Firefox ou Safari recentes). Para a geração de legendas, WebGPU (Chrome/Edge) deixa a transcrição muito mais rápida.

## Rodando no Windows 10/11

1. Instale o Node.js LTS em <https://nodejs.org> (o instalador `.msi` já inclui o npm). Na instalação, marque **"Add to PATH"**.
2. Abra o **PowerShell** ou o **Terminal do Windows** e confira a versão:

   ```bash
   node -v
   ```

3. Entre na pasta do projeto (exemplo):

   ```bash
   cd C:\Projetos\mediatools
   ```

4. Instale as dependências. O `postinstall` copia os arquivos WASM do FFmpeg e do Transformers.js para `public/vendor`:

   ```bash
   npm install
   ```

5. Copie o arquivo de ambiente (opcional; os padrões já funcionam):

   ```bash
   copy .env.example .env.local
   ```

6. Inicie em modo de desenvolvimento e abra <http://localhost:3000>:

   ```bash
   npm run dev
   ```

Para testar a versão de produção localmente:

```bash
npm run build
```

```bash
npm start
```

> Se o PowerShell bloquear scripts (`npm.ps1 cannot be loaded`), use o Prompt de Comando (`cmd`). Outra opção é rodar uma vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
>
> No Linux e no macOS os comandos são os mesmos; troque `copy` por `cp`.

## Variáveis de ambiente

Todas são opcionais. Veja `.env.example`.

| Variável | Padrão | Função |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | URL da Vercel ou `http://localhost:3000` | URL canônica usada em SEO, sitemap e Open Graph. |
| `NEXT_PUBLIC_FFMPEG_CORE_SOURCE` | `cdn` | `cdn` carrega o núcleo do FFmpeg (~31 MB) do jsDelivr e cai para a cópia local se falhar. Esse tráfego não conta na banda da Vercel. `local` usa só a cópia em `/vendor`. |
| `LINK_PROXY_MAX_MB` | `200` | Tamanho máximo de um arquivo servido pelo proxy de links. Use `0` para desativar o proxy. |
| `API_RATE_LIMIT_PER_MINUTE` | `60` | Requisições por minuto, por IP, nas rotas `/api`. |

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento (Turbopack) |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm run typecheck` | Verificação de tipos do TypeScript |
| `npm test` | Testes unitários: legendas, validação de URL/SSRF e parser HLS |
| `npm run test:e2e` | Testes ponta a ponta com Playwright e mídias reais (veja abaixo) |

### Testes ponta a ponta

Os testes e2e abrem cada ferramenta no Chromium, enviam arquivos reais, rodam o processamento e **validam os arquivos baixados com `ffprobe`** (duração, codecs, resolução etc.). Requisitos: `ffmpeg`/`ffprobe` instalados no sistema e o Playwright.

```bash
node tests/fixtures/generate.mjs
```

```bash
npm run build
```

Inicie o servidor permitindo o host de teste local. A variável só tem efeito fora da Vercel:

```bash
MEDIATOOLS_TEST_ALLOW_HOSTS=127.0.0.1:8099 npm start
```

Em outro terminal:

```bash
BASE_URL=http://localhost:3000 npm run test:e2e
```

Os testes usam o Chromium completo do Playwright (não o headless-shell), para que erros de WebAssembly apareçam como exceções, como num navegador real. Para ver os logs do FFmpeg, defina `MT_DEBUG=1`; no navegador, o equivalente é rodar `localStorage.mtDebug = "1"` no console.

Para rodar só alguns casos, passe um filtro (`npm run test:e2e -- audio`). Em caso de falha, um screenshot fica em `tests/output/<caso>/falha.png`.

## Deploy na Vercel (plano Hobby, gratuito)

1. Crie um repositório no GitHub e envie o projeto (a pasta `public/vendor` é gerada no build, não precisa ser versionada).
2. Em <https://vercel.com/new>, importe o repositório. A Vercel detecta o Next.js automaticamente; não é preciso mudar nenhum comando.
3. Opcional: em *Settings → Environment Variables*, defina `NEXT_PUBLIC_SITE_URL` com o domínio final.
4. Clique em **Deploy**.

Pelo CLI, também funciona:

```bash
npx vercel
```

Notas de custo:

- O plano Hobby não cobra excedentes. Se um limite mensal for atingido, o projeto é pausado, não cobrado.
- O que consome a cota é principalmente o proxy de links. Ele só é usado quando o servidor de origem não permite CORS e cada arquivo tem um teto (`LINK_PROXY_MAX_MB`).
- O núcleo do FFmpeg e os modelos Whisper vêm de CDNs públicas (jsDelivr e Hugging Face), fora da banda da Vercel.

## Estrutura

```
src/
  app/                 Rotas (App Router): home, /ferramentas, /sobre, /privacidade,
                       uma pasta por ferramenta, /api/link/*, /og, sitemap, robots
  components/
    layout/            Header, Footer, busca (Ctrl+K), alternância de tema
    tool/              Blocos comuns das ferramentas (upload, progresso, resultados,
                       timeline, editor de corte, recorte, editor de legendas…)
    ui/                Botões, cards e campos
    brand/             Logo (provisório)
  config/              site.ts (nome, marca) e limits.ts (limites de arquivo/memória)
  hooks/               useJob, useMediaInfo, useWaveform, useVideoThumbs…
  lib/
    engine/            Motor central de processamento (FFmpeg.wasm): fila, progresso,
                       cancelamento, limpeza, validação de saída, ffprobe, presets
    audio/ subtitles/  Bibliotecas de domínio (PCM/WAV/FFT/separação, parsers de
    image/ link/       legenda, codecs de imagem, download e HLS)
    server/            SSRF guard e rate limit (somente servidor)
    tools/             Catálogo das 35 ferramentas (fonte única de nomes, rotas,
                       viabilidade, limitações e SEO)
  tools/               Componentes de cada ferramenta
  workers/             Web Workers (separação de voz, Whisper)
scripts/copy-wasm.mjs  Copia FFmpeg/Transformers para public/vendor
tests/                 unit/, e2e/ (Playwright) e fixtures/ (gerador de mídias)
docs/                  Planejamento técnico e matriz de viabilidade
```

### Adicionando uma ferramenta

1. Registre-a em `src/lib/tools/catalog.ts` (id, rota, categoria, viabilidade, limitação, relacionadas).
2. Crie o componente em `src/tools/` usando `useJob` e `getEngine().run({...})`. O motor cuida de fila, progresso, cancelamento e limpeza.
3. Crie `src/app/<rota>/page.tsx`:

   ```tsx
   export const metadata = toolMetadata("id");
   export default function Page() {
     return <ToolPage id="id"><MinhaFerramenta /></ToolPage>;
   }
   ```

Home, busca, menu, sitemap e ferramentas relacionadas passam a incluí-la automaticamente.

## Identidade visual

Para ajustar a identidade:

- **Cores:** edite os tokens em `src/app/globals.css`: `:root` para o tema escuro e `.light` para o claro (`--brand`, `--accent`, `--bg`, `--surface`…). Todo o Tailwind deriva desses tokens.
- **Logo:** troque o SVG em `src/components/brand/Logo.tsx` e o ícone em `public/icon.svg`.
- **Nome da plataforma:** `src/config/site.ts`.

## Limitações conhecidas

- **YouTube/Vimeo:** só mostram informações públicas (oEmbed). Os Termos de Serviço não permitem baixar esses vídeos fora dos recursos oficiais, e a plataforma não contorna DRM. Como alternativa, o usuário pode enviar um arquivo que tenha direito de usar.
- **Separação de voz:** usa DSP espectral (canal central), não IA. O Demucs é inviável no navegador a custo zero.
- **Redução de ruído:** usa filtros clássicos (`afftdn`/`anlmdn`), não IA.
- **Legendas em imagem** (PGS/VobSub) não viram texto sem OCR.
- **Codificadores:** o núcleo FFmpeg.wasm tem falhas em VP9, libopus, mjpeg e x265 e não inclui AV1. A plataforma usa VP8 + Opus nativo no WebM, Canvas para JPG e AVIF apenas quando o navegador o codifica (detalhes em `docs/PLANEJAMENTO.md`).
- **Tamanho:** arquivos muito grandes dependem da memória do aparelho (limites em `src/config/limits.ts`). Em celulares o teto é menor.
- **Rate limit** em memória: vale por instância serverless. É suficiente contra abuso casual, mas não é global.
