# MediaTools: planejamento técnico e matriz de viabilidade

## 1. Premissas

| Requisito | Decisão |
|---|---|
| Custo adicional de R$ 0,00 | Somente o plano Hobby da Vercel e CDNs públicas gratuitas (jsDelivr e Hugging Face). Sem VPS, banco, fila, storage ou APIs pagas. |
| Processamento | Local, no navegador: FFmpeg.wasm (single-thread), Transformers.js (Whisper), Web Workers, Canvas e Web Audio. |
| Privacidade | Os arquivos do usuário nunca saem do dispositivo. O servidor só lê metadados de links públicos e repassa pedaços de arquivos de links diretos (proxy opcional). |
| Honestidade da interface | Cada ferramenta mostra o selo de viabilidade e sua limitação. Nenhum botão simula um resultado: se algo não é possível, a interface explica o motivo e oferece uma alternativa. |
| Termos de uso | YouTube e Vimeo mostram só informações públicas (oEmbed). Não há download desses serviços nem qualquer mecanismo para contornar DRM; playlists HLS criptografadas são recusadas. |

## 2. Limites do plano Hobby que guiaram a arquitetura

- **Corpo de resposta e de requisição das Functions: 4,5 MB.** Por isso não há upload de mídia para o servidor, e o proxy de links serve pedaços de no máximo 4 MB (requisições `Range`).
- **Tempo de execução das Functions:** limitado. O projeto configura `maxDuration: 30` em `vercel.json`. Nenhuma operação de servidor depende de processamento longo.
- **Banda/transferência mensal limitada.** O proxy é o último recurso: o navegador tenta primeiro o download direto (CORS). Cada arquivo tem um teto (`LINK_PROXY_MAX_MB`) e o proxy pode ser desligado com `0`. O núcleo do FFmpeg (~31 MB) e os modelos Whisper são baixados de CDNs públicas, sem passar pela Vercel.
- **Sem cobrança de excedente:** ao atingir um limite, o projeto Hobby é pausado. Assim, o custo continua zero mesmo num pico de uso.
- **Sem estado persistente:** o rate limit fica em memória (por instância). Não há dados de usuário para guardar.

Também por causa do custo zero, o FFmpeg.wasm usa o **núcleo single-thread**. Ele não exige os cabeçalhos COOP/COEP (`SharedArrayBuffer`), que quebrariam o embed do player do YouTube e o uso de CDNs. O preço é velocidade: recodificações são mais lentas que em programas nativos, e a interface avisa isso.

### Codificadores do núcleo FFmpeg.wasm (verificado em testes)

Os testes ponta a ponta no Chromium encontraram problemas no núcleo `@ffmpeg/core` 0.12.x. A plataforma foi ajustada para contorná-los:

| Codificador | Situação no WASM | Solução adotada |
|---|---|---|
| `libvpx-vp9` (VP9) | `memory access out of bounds` | WebM gerado com **VP8** (`libvpx`), que funciona. Copiar VP9 existente (sem recodificar) continua funcionando. |
| `libopus` | `memory access out of bounds` | Codificador **Opus nativo** do FFmpeg (`-c:a opus -strict -2`, 48 kHz). |
| `mjpeg` (JPG) | trava | O FFmpeg gera PNG e o **Canvas** codifica o JPG. |
| `libx265` (HEVC) | trava | Não é usado. |
| AV1/AVIF | não incluído no núcleo | AVIF só onde o navegador codifica via Canvas. Nos outros, a opção aparece como indisponível. |
| H.264, MPEG-4, Theora, VP8, AAC, MP3, Vorbis, FLAC, ALAC, AC-3, WMA, PCM, GIF, TIFF, BMP, PNG, WebP | funcionam | — |

Outro achado: no FFmpeg.wasm o **nível de log é global** e persiste entre execuções no mesmo worker. Um `ffprobe -v error` silenciava os jobs seguintes, quebrando o progresso e as medições (loudnorm, volumedetect, silencedetect). Por isso o motor define `-loglevel info` em todo job.

## 3. Matriz de viabilidade

Legenda:

- **Total:** totalmente viável gratuitamente.
- **Limitada:** viável com limitações.
- **Pesada:** viável com processamento local mais pesado.
- **Inviável:** não viável nas condições atuais.

### Links

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Processador de vídeos por link | `/youtube` | Limitada | `/api/link/info` identifica a plataforma: YouTube/Vimeo via oEmbed (só informações) e links diretos com um GET de 1 byte. O download é direto (CORS) ou pelo proxy em pedaços de 4 MB, com SSRF guard. O resultado é processado no FFmpeg.wasm (MP4/WebM/MP3…). HLS: parser de master/media playlists, com escolha de variante e áudio. | Não baixa YouTube/Vimeo (ToS); oferece upload como alternativa. Recusa HLS criptografado e páginas HTML. |
| Recortador de vídeos por link | `/youtube/cutter` | Limitada | Igual ao processador, mais uma timeline de corte. No HLS, baixa **só os segmentos** do trecho escolhido. A duração de vídeos do YouTube vem da IFrame API oficial, só para exibição. | Mesmas regras; arquivos diretos são baixados inteiros antes do corte. |

### Vídeo

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Conversor de vídeo | `/video/converter` | Total | ffprobe + **stream copy** quando os codecs cabem no contêiner de destino; senão recodifica (H.264/AAC, VP8/Opus, MPEG-4, Theora). | Recodificação lenta (single-thread). |
| Compressor de vídeo | `/video/compressor` | Pesada | CRF por qualidade, por resolução ou por **tamanho-alvo** (bitrate calculado pela duração). Compara original e resultado. | Exige recodificação completa. |
| Cortador de vídeo | `/video/cutter` | Total | Timeline com miniaturas. Modo rápido (copy, cortes em keyframes) ou preciso (recodifica). | — |
| Divisor de vídeos | `/video/split` | Total | Por número de partes iguais ou por duração de cada parte; modo rápido (copy) ou exato (recodifica). Saídas em ZIP. | Modo rápido corta em keyframes. |
| Extrator de áudio | `/video/extract-audio` | Total | Copy da faixa original (M4A/OGG…) ou conversão para MP3/WAV/FLAC/Opus. | — |
| Redimensionador de vídeos | `/video/resize` | Pesada | Presets (1080p, 720p, vertical…), proporções com `pad`/`crop` e medidas manuais. | Recodifica. |
| Conversor de vídeo para GIF | `/video/to-gif` | Total | GIF com paleta otimizada (`palettegen`/`paletteuse`), FPS e largura configuráveis. | GIFs longos ficam grandes. |
| Criador de GIF por trecho | `/video/gif-maker` | Total | Mesmo motor, com seleção de trecho na timeline. | — |
| Alterador de velocidade | `/video/speed` | Pesada | `setpts` mais uma cadeia `atempo` (mantém o tom). | Recodifica. |
| Removedor de áudio | `/video/remove-audio` | Total | `-an` com copy do vídeo. | — |
| Extrator de frames | `/video/extract-frames` | Total | Frame único, a cada N segundos ou N frames distribuídos num trecho (filtro `select`, que pega o frame exato em cada instante), ou todos os frames de um trecho. O FFmpeg gera PNG; JPG e WebP são codificados pelo Canvas. Galeria com rótulo de tempo, ZIP e botão para abrir o frame no editor de imagens. | Até 300 frames por vez. |
| Cortador de enquadramento | `/video/crop` | Pesada | Caixa de recorte arrastável sobre o vídeo, presets de proporção, filtro `crop`. | Recodifica. |
| Marca d'água | `/video/watermark` | Pesada | Texto renderizado em Canvas (PNG) ou imagem enviada, aplicado com `overlay`: posição, opacidade e escala. | Recodifica. |
| Juntador de vídeos | `/video/merge` | Pesada | Usa o concat demuxer (copy) quando os parâmetros coincidem; senão normaliza (scale/pad/fps/áudio) e concatena. | A soma dos arquivos precisa caber na memória. |

### Áudio

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Conversor de áudio | `/audio/converter` | Total | MP3, AAC/M4A, WAV, FLAC, OGG, Opus, em lote. | — |
| Compressor de áudio | `/audio/compressor` | Total | Bitrate/CBR/VBR, mono, taxa de amostragem. | — |
| Cortador de áudio | `/audio/cutter` | Total | Forma de onda (Web Audio), corte preciso, fade in/out. | — |
| Normalizador de volume | `/audio/normalize` | Total | `loudnorm` em duas passagens (LUFS alvo), pico com `volumedetect` + `alimiter`, ou `dynaudnorm`. | — |
| Removedor de silêncio | `/audio/remove-silence` | Total | Detecta com `silencedetect` e mostra os trechos na onda; remove com `silenceremove` (total ou encurtando). | — |
| Conversor estéreo/mono | `/audio/channels` | Total | Mono por mixagem ou só L/R, estéreo duplicado, troca de canais. | — |
| Removedor de ruído | `/audio/noise-removal` | Limitada | `afftdn`/`anlmdn`, passa-altas e remoção de zumbido (50/60 Hz). | Não é IA: ruído variável é pouco reduzido. |
| Separador de voz e instrumental | `/audio/vocal-separator` | Limitada | DSP em Web Worker: STFT (N=4096) e máscara de similaridade de panorama (Avendano) na faixa da voz. | Demucs avaliado como **inviável** (modelo de centenas de MB, minutos de CPU por música). O resultado é aproximado e exige estéreo com voz centralizada. |
| Criador de toques | `/audio/ringtone` | Total | Trecho de até 30/40 s, fades, saída M4R (iPhone) ou MP3/OGG. | — |

### Legendas

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Extrator de legendas | `/subtitles/extract` | Limitada | ffprobe lista as faixas e o FFmpeg exporta SRT/ASS/VTT. | PGS/VobSub (imagem) não viram texto sem OCR. |
| Conversor de legendas | `/subtitles/converter` | Total | Parsers próprios: SRT, VTT, ASS/SSA, SBV, LRC, TXT, JSON. Detecta a codificação, aplica atraso e validação. | — |
| Gerador automático de legendas | `/subtitles/generator` | Pesada | Whisper tiny/base/small (Transformers.js) em Web Worker, com WebGPU e fallback para WASM. O áudio é extraído a 16 kHz pelo FFmpeg. Segmentação em cues editáveis. | O modelo (40–250 MB) é baixado uma vez do Hugging Face. Sem WebGPU fica lento. Teto de 60 min. |
| Editor de legendas | `/subtitles/editor` | Total | Edição com player sincronizado, ajuste de tempos, divisão e junção, validação de sobreposição, exportação em todos os formatos. | — |

### Imagem

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Editor de imagens | `/image/editor` | Total | Canvas: recortar (livre ou proporção fixa), girar, espelhar, redimensionar em etapas, ajustes (brilho, contraste, saturação, desfoque, P&B, sépia) com prévia ao vivo via filtro CSS e aplicação com `ctx.filter`, texto arrastável com contorno, desfazer/refazer (25 passos), colar com Ctrl+V e exportar PNG/JPG/WebP. Recebe frames do extrator pela memória da aba, sem upload. | — |
| Conversor de imagens | `/image/converter` | Total | Canvas para PNG/JPG/WebP (e AVIF onde o navegador codifica); encoders próprios para BMP e ICO; FFmpeg para GIF/TIFF. Decodificação com fallback no FFmpeg. Em lote, com ZIP. | — |
| Compressor de imagens | `/image/compressor` | Total | Qualidade e redução de dimensões, com comparação antes/depois (slider). | — |
| Redimensionador de imagens | `/image/resize` | Total | Redução em etapas (alta qualidade), por pixels, % ou preset. | — |
| Criador de thumbnails | `/image/thumbnail` | Total | Canvas 1280×720 a partir de imagem ou frame de vídeo, com recorte, texto e contorno. | — |

### Análise

| Ferramenta | Rota | Classe | Implementação | Limitação |
|---|---|---|---|---|
| Analisador de mídia | `/media/analyzer` | Total | ffprobe (WASM): contêiner, faixas, codecs, resolução, FPS, bitrate, canais, metadados. Exporta em JSON. | — |

**Resumo:**

- 22 ferramentas totalmente viáveis.
- 7 com processamento local pesado.
- 5 viáveis com limitações.

A única abordagem considerada **inviável** foi a separação de voz por IA (Demucs). Ela foi substituída por DSP, e a interface diz isso claramente.

## 4. Arquitetura

```
Navegador
 ├─ Páginas (Next.js App Router, pré-renderizadas como estáticas)
 ├─ Componentes de ferramenta ── useJob (estado, progresso, cancelar)
 │        │
 │        └─ MediaEngine (singleton, fila de jobs)
 │             ├─ FFmpeg.wasm em Web Worker (núcleo via CDN, com fallback local)
 │             ├─ WORKERFS: arquivos montados sem cópia para a memória do WASM
 │             ├─ diretórios por job (/jobN/in|out|extra), limpos ao final
 │             ├─ progresso pelo log (time=), cancelamento por terminate()
 │             ├─ validação da saída (arquivo vazio = erro) e ffprobe opcional
 │             └─ reinício do worker após jobs grandes (>150 MB) ou erro inesperado
 ├─ Workers dedicados: whisper.worker (Transformers.js), vocal.worker (STFT)
 └─ Canvas / Web Audio para imagem e forma de onda

Vercel (Functions)
 ├─ /api/link/info   metadados (oEmbed, ou GET de 1 byte)
 └─ /api/link/proxy  pedaços Range ≤ 4 MB, same-origin, teto por arquivo
      └─ SSRF guard: só http/https, sem credenciais na URL, portas comuns,
         DNS resolvido e IPs privados/loopback/link-local/metadata bloqueados,
         redirecionamentos revalidados um a um, timeout. Rate limit por IP.
```

### Segurança

- Nenhum argumento de FFmpeg vem do usuário: os comandos são montados a partir de opções validadas (selects, números com limites).
- Uploads são validados por extensão/MIME, tamanho (limites por tipo e por dispositivo) e assinatura (executáveis e scripts são recusados).
- Cabeçalhos de segurança: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` e `X-Frame-Options`. Uma CSP estrita não foi aplicada porque o FFmpeg.wasm e o Transformers.js precisam de `blob:` workers, `wasm-unsafe-eval` e CDNs; ela pode ser adicionada depois, listando essas origens.
- Legendas e nomes de arquivos são renderizados como texto, nunca como HTML.

### Memória

- Os limites ficam em `src/config/limits.ts`: aviso a partir de 500 MB; máximo de 2 GB no desktop e 400 MB em dispositivos com pouca memória; imagens até 120 MP.
- A montagem por WORKERFS evita duplicar a entrada na memória do WASM.
- Arquivos intermediários são apagados após cada job e as URLs de objeto são revogadas ao desmontar.

## 5. Plano de desenvolvimento (executado)

1. Fundação: configuração, tema claro/escuro, layout, catálogo central das ferramentas, home com categorias, populares e busca.
2. Motor central (FFmpeg.wasm) e componentes compartilhados: upload, progresso, resultados, timeline, editor de corte, ZIP.
3. As 35 ferramentas, cada uma com rota, metadados, Open Graph e JSON-LD.
4. Rotas de link com SSRF guard e rate limit; HLS.
5. SEO: sitemap, robots, imagens OG dinâmicas (`/og`), páginas "Como funciona" e "Privacidade".
6. Testes:
   - unitários (legendas, URL/SSRF, HLS);
   - e2e com Playwright e mídias reais, validando cada saída com ffprobe.

## 6. Próximos passos sugeridos

- Se a marca mudar, trocar os tokens em `globals.css`, `Logo.tsx` e `public/icon.svg`.
- Validar o Gerador de legendas num navegador com acesso ao Hugging Face (o ambiente de desenvolvimento usado tinha a rede bloqueada para o download dos modelos).
- Se o tráfego crescer, considerar o núcleo multi-thread do FFmpeg em rotas isoladas com COOP/COEP.
