import type { CategoryDef, ToolDef, CategoryId } from "./types";
import { utilityTools } from "./utilities";

export const categories: CategoryDef[] = [
  { id: "files", title: "Conversor e PDF", description: "Converta documentos, PDFs, imagens, planilhas, áudios e vídeos entre formatos, e junte, divida ou organize PDFs.", icon: "fileconvert", nav: "Conversor" },
  { id: "link", title: "Vídeos por link", description: "Analise e processe mídia de fontes autorizadas a partir de um link.", icon: "link", nav: "Por link" },
  { id: "video", title: "Vídeo", description: "Converta, comprima, corte, redimensione e edite vídeos.", icon: "video" },
  { id: "audio", title: "Áudio", description: "Converta, corte, normalize e limpe arquivos de áudio.", icon: "audio" },
  { id: "subtitles", title: "Legendas", description: "Extraia, converta, gere e edite legendas.", icon: "subtitles" },
  { id: "image", title: "Imagem", description: "Converta, comprima, redimensione e crie thumbnails.", icon: "image" },
  { id: "media", title: "Análise", description: "Inspecione codecs, bitrate, resolução e metadados.", icon: "analyze" },
  { id: "text", title: "Texto", description: "Conte, limpe, compare, ordene e transforme textos.", icon: "case", group: "utilities" },
  { id: "codes", title: "Códigos", description: "Binário, Morse, Base64, hash, cifras e outras conversões de código.", icon: "binary", group: "utilities" },
  { id: "generators", title: "Geradores", description: "QR Code, código de barras, senhas, CPF, CNPJ, sorteios e dados para testes.", icon: "qr", group: "utilities" },
  { id: "calc", title: "Calculadoras", description: "Porcentagem, datas, horas, juros, unidades, moedas, CEP e mais.", icon: "calculator", group: "utilities" },
];

const FF = "FFmpeg.wasm (local)";

export const tools: ToolDef[] = [
  // ───────────── CONVERSOR E PDF ─────────────
  {
    id: "file-converter", route: "/converter", category: "files",
    title: "Conversor de arquivos", short: "Converter arquivos",
    description: "Converta quase qualquer arquivo: Word, PDF, Excel, PowerPoint, imagens (JPG, PNG, WebP, SVG, HEIC…), áudio, vídeo e legendas. Envie o arquivo, escolha o formato e pronto: PDF para Word, Word para PDF, JPG para PDF, JPG para SVG, Excel para PDF, CSV para Excel, MP4 para MP3 e muito mais.",
    keywords: ["converter", "conversor", "pdf para word", "word para pdf", "jpg para pdf", "jpg para png", "png para jpg", "jpg para svg", "pdf para jpg", "excel para pdf", "csv para excel", "docx", "xlsx", "pptx", "heic", "webp", "mp4 para mp3", "ilovepdf", "formato"],
    icon: "fileconvert", viability: "full", engine: "PDF.js, pdf-lib, pdfmake, mammoth, docx e FFmpeg.wasm (local)", popular: true,
    limitation: "Tudo é convertido no seu navegador. PDF → Word recupera texto, títulos e parágrafos, mas layouts com colunas e tabelas complexas podem mudar (use “Páginas como imagem” para manter a aparência). PowerPoint vira PDF com o texto, tabelas e imagens de cada slide, sem o design original. Arquivos antigos .doc, .xls e .ppt precisam ser salvos antes como .docx, .xlsx ou .pptx.",
    related: ["pdf-merge", "pdf-split", "image-converter"],
  },
  {
    id: "pdf-merge", route: "/pdf/juntar", category: "files",
    title: "Juntar PDF", short: "Juntar PDF",
    description: "Una vários PDFs (e imagens) em um único arquivo, na ordem que você escolher.",
    keywords: ["juntar pdf", "unir pdf", "mesclar pdf", "combinar pdf", "merge"],
    icon: "merge", viability: "full", engine: "pdf-lib (local)", popular: true,
    related: ["pdf-split", "pdf-organize", "file-converter"],
  },
  {
    id: "pdf-split", route: "/pdf/dividir", category: "files",
    title: "Dividir PDF", short: "Dividir PDF",
    description: "Separe as páginas de um PDF em vários arquivos ou extraia só os intervalos que você precisa (ex.: 1-3, 5, 8-10).",
    keywords: ["dividir pdf", "separar pdf", "extrair páginas", "split", "cortar pdf"],
    icon: "split", viability: "full", engine: "pdf-lib (local)",
    related: ["pdf-merge", "pdf-organize", "file-converter"],
  },
  {
    id: "pdf-organize", route: "/pdf/organizar", category: "files",
    title: "Organizar, girar e excluir páginas do PDF", short: "Organizar PDF",
    description: "Veja as páginas do PDF em miniatura, arraste para mudar a ordem, gire e exclua páginas, e salve um novo PDF.",
    keywords: ["organizar pdf", "girar pdf", "rotacionar pdf", "excluir páginas", "reordenar", "apagar página"],
    icon: "pages", viability: "full", engine: "PDF.js + pdf-lib (local)",
    related: ["pdf-merge", "pdf-split", "file-converter"],
  },

  // ───────────── A — LINK ─────────────
  {
    id: "link-processor", route: "/youtube", category: "link",
    title: "Processador de vídeos por link", short: "Vídeo por link",
    description: "Cole o link de um vídeo de fonte autorizada (arquivo direto ou playlist HLS sem DRM), veja informações, escolha a qualidade e exporte MP4 ou MP3, inteiro ou só um trecho.",
    keywords: ["youtube", "link", "url", "baixar", "download", "mp4", "mp3", "hls", "m3u8"],
    icon: "link", viability: "limited", engine: `${FF} + rota serverless de metadados`,
    limitation: "Links do YouTube exibem apenas informações públicas (oEmbed): os Termos de Serviço do YouTube não permitem baixar vídeos fora dos recursos oficiais, então o download não é oferecido. Funciona com links diretos de arquivos (MP4, WebM, MP3…) e playlists HLS sem criptografia.",
    popular: true, related: ["link-cutter", "video-cutter", "video-extract-audio"],
  },
  {
    id: "link-cutter", route: "/youtube/cutter", category: "link",
    title: "Recortador de vídeos por link", short: "Recortar por link",
    description: "Selecione apenas um intervalo de um vídeo autorizado a partir do link e exporte o trecho em MP4 ou MP3.",
    keywords: ["recortar", "trecho", "link", "url", "intervalo"],
    icon: "scissors", viability: "limited", engine: `${FF} + rota serverless de metadados`,
    limitation: "Mesmas regras do processador por link: somente fontes que permitem download. O arquivo inteiro é baixado para o navegador antes do recorte.",
    related: ["link-processor", "video-cutter", "audio-cutter"],
  },

  // ───────────── B — VÍDEO ─────────────
  {
    id: "video-converter", route: "/video/converter", category: "video",
    title: "Conversor de vídeo", short: "Converter vídeo",
    description: "Converta entre MP4, MOV, MKV, WebM, AVI e outros formatos. Quando possível, copia os fluxos sem recodificar para preservar a qualidade.",
    keywords: ["converter", "mp4", "mov", "mkv", "webm", "avi", "formato"],
    icon: "convert", viability: "full", engine: FF, popular: true,
    limitation: "A recodificação no navegador é mais lenta que em programas nativos (roda em uma única thread).",
    related: ["video-compressor", "video-resize", "media-analyzer"],
  },
  {
    id: "video-compressor", route: "/video/compressor", category: "video",
    title: "Compressor de vídeo", short: "Comprimir vídeo",
    description: "Reduza o tamanho de vídeos escolhendo qualidade, resolução ou bitrate, e compare o tamanho original com o final.",
    keywords: ["comprimir", "reduzir", "tamanho", "compactar", "bitrate"],
    icon: "compress", viability: "heavy", engine: FF, popular: true,
    limitation: "Exige recodificação completa: vídeos longos podem levar vários minutos.",
    related: ["video-converter", "video-resize", "audio-compressor"],
  },
  {
    id: "video-editor", route: "/video/editor", category: "video",
    title: "Editor de vídeo", short: "Editar vídeo",
    description: "Editor completo com linha do tempo multifaixa: corte, divisão, aparar e encaixe, faixa magnética, várias linhas do tempo por projeto. Títulos e formas, 47 efeitos, 20 filtros, 27 transições, máscaras, recorte de fundo verde, quadros-chave com curvas, animações de entrada, saída e loop, velocidade e reverso, congelar quadro. Áudio com volume e efeitos (isolar voz, reduzir ruído, eco, robô, telefone…), 28 efeitos sonoros, narração pelo microfone, legendas automáticas e texto para fala com IA local. Exporta MP4, WebM, MOV e GIF até 4K usando a placa de vídeo.",
    keywords: ["editor", "editar", "edição", "timeline", "linha do tempo", "montagem", "capcut", "multifaixa", "transição", "efeitos", "filtros", "títulos", "texto", "legendas automáticas", "quadros-chave", "keyframe", "chroma key", "fundo verde", "máscara", "narração", "velocidade", "reverso", "congelar", "tts", "texto para fala", "exportar mp4", "4k"],
    icon: "clapper", viability: "full", engine: "WebCodecs + Canvas + Web Audio (local)", popular: true,
    limitation: "A exportação de vídeo precisa de WebCodecs (Chrome, Edge ou Firefox recentes, ou o aplicativo para Windows). Legendas automáticas, voz e remoção de fundo baixam o modelo de IA uma vez. O áudio dos arquivos fica na memória durante a edição.",
    related: ["video-cutter", "video-merge", "subtitles-generator"],
  },
  {
    id: "video-cutter", route: "/video/cutter", category: "video",
    title: "Cortador de vídeo", short: "Cortar vídeo",
    description: "Defina início e fim em uma timeline com marcadores arrastáveis, pré-visualize e exporte apenas o trecho selecionado.",
    keywords: ["cortar", "aparar", "trim", "trecho", "timeline"],
    icon: "scissors", viability: "full", engine: FF, popular: true,
    related: ["video-split", "video-to-gif", "video-merge"],
  },
  {
    id: "video-split", route: "/video/split", category: "video",
    title: "Divisor de vídeos", short: "Dividir vídeo",
    description: "Divida um vídeo em partes iguais, por duração de cada parte ou por quantidade de partes, e baixe todos os arquivos.",
    keywords: ["dividir", "partes", "segmentar", "split"],
    icon: "split", viability: "full", engine: FF,
    related: ["video-cutter", "video-merge", "video-compressor"],
  },
  {
    id: "video-extract-audio", route: "/video/extract-audio", category: "video",
    title: "Extrator de áudio de vídeos", short: "Extrair áudio",
    description: "Extraia a trilha sonora de um vídeo em MP3, WAV, AAC, FLAC, OGG ou Opus, escolhendo a qualidade.",
    keywords: ["extrair", "áudio", "mp3", "wav", "trilha", "som"],
    icon: "audio", viability: "full", engine: FF, popular: true,
    related: ["audio-converter", "video-remove-audio", "audio-cutter"],
  },
  {
    id: "video-resize", route: "/video/resize", category: "video",
    title: "Redimensionador de vídeos", short: "Redimensionar vídeo",
    description: "Altere a resolução com presets (1080p, 720p, vertical 1080x1920…), proporções 16:9, 9:16, 1:1 e 4:5 ou medidas manuais, preservando a proporção.",
    keywords: ["redimensionar", "resolução", "1080p", "720p", "vertical", "proporção"],
    icon: "resize", viability: "heavy", engine: FF,
    related: ["video-crop", "video-compressor", "video-converter"],
  },
  {
    id: "video-to-gif", route: "/video/to-gif", category: "video",
    title: "Conversor de vídeo para GIF", short: "Vídeo para GIF",
    description: "Transforme um vídeo em GIF animado com paleta otimizada, definindo início, fim, FPS, resolução e qualidade.",
    keywords: ["gif", "animado", "converter", "meme"],
    icon: "gif", viability: "full", engine: FF, popular: true,
    related: ["gif-maker", "video-cutter", "video-extract-frames"],
  },
  {
    id: "gif-maker", route: "/video/gif-maker", category: "video",
    title: "Criador de GIF por trecho", short: "GIF por trecho",
    description: "Escolha um trecho pela timeline, defina a duração, FPS e resolução, e pré-visualize o GIF antes de baixar.",
    keywords: ["gif", "trecho", "criar", "pré-visualizar"],
    icon: "gif", viability: "full", engine: FF,
    related: ["video-to-gif", "video-cutter", "video-speed"],
  },
  {
    id: "video-speed", route: "/video/speed", category: "video",
    title: "Alterador de velocidade", short: "Velocidade",
    description: "Acelere ou desacelere vídeos (0.25x a 4x) com ajuste do áudio sem alterar o tom.",
    keywords: ["velocidade", "acelerar", "câmera lenta", "slow motion", "2x"],
    icon: "speed", viability: "heavy", engine: FF,
    related: ["video-cutter", "gif-maker", "video-converter"],
  },
  {
    id: "video-remove-audio", route: "/video/remove-audio", category: "video",
    title: "Removedor de áudio de vídeos", short: "Remover áudio",
    description: "Remova completamente a faixa de áudio e exporte o vídeo sem som, sem recodificar a imagem.",
    keywords: ["remover", "áudio", "mudo", "sem som", "silenciar"],
    icon: "mute", viability: "full", engine: FF,
    related: ["video-extract-audio", "video-converter", "video-watermark"],
  },
  {
    id: "video-extract-frames", route: "/video/extract-frames", category: "video",
    title: "Extrator de frames", short: "Extrair frames",
    description: "Capture um frame em um instante exato, um a cada X segundos ou N frames distribuídos num trecho, em PNG, JPG ou WebP. Veja tudo numa galeria, baixe em ZIP ou abra qualquer frame no editor de imagens.",
    keywords: ["frame", "quadro", "captura", "screenshot", "imagem", "png", "jpg", "webp", "print"],
    icon: "frames", viability: "full", engine: FF,
    related: ["image-editor", "image-thumbnail", "video-to-gif"],
  },
  {
    id: "video-crop", route: "/video/crop", category: "video",
    title: "Cortador de enquadramento", short: "Recortar enquadramento",
    description: "Recorte uma região do vídeo arrastando a área sobre a pré-visualização, com proporções fixas ou livres.",
    keywords: ["crop", "recortar", "enquadramento", "região", "área"],
    icon: "crop", viability: "heavy", engine: FF,
    related: ["video-resize", "video-watermark", "video-converter"],
  },
  {
    id: "video-watermark", route: "/video/watermark", category: "video",
    title: "Adicionador de marca d'água", short: "Marca d'água",
    description: "Insira um texto ou imagem como marca d'água, definindo tamanho, posição, transparência e intervalo de exibição.",
    keywords: ["marca d'água", "watermark", "logo", "texto", "sobrepor"],
    icon: "watermark", viability: "heavy", engine: FF,
    related: ["video-crop", "image-thumbnail", "video-converter"],
  },
  {
    id: "video-merge", route: "/video/merge", category: "video",
    title: "Juntador de vídeos", short: "Juntar vídeos",
    description: "Envie vários vídeos, organize a ordem e gere um único arquivo. Vídeos compatíveis são unidos sem recodificar; diferentes são normalizados.",
    keywords: ["juntar", "unir", "mesclar", "concatenar", "merge"],
    icon: "merge", viability: "heavy", engine: FF,
    limitation: "Todos os vídeos ficam na memória do navegador ao mesmo tempo; a soma deve respeitar o limite de tamanho.",
    related: ["video-split", "video-cutter", "video-resize"],
  },

  // ───────────── C — ÁUDIO ─────────────
  {
    id: "audio-converter", route: "/audio/converter", category: "audio",
    title: "Conversor de áudio", short: "Converter áudio",
    description: "Converta entre MP3, WAV, AAC/M4A, FLAC, OGG, Opus e outros formatos, escolhendo qualidade e bitrate.",
    keywords: ["converter", "mp3", "wav", "aac", "flac", "ogg", "opus", "m4a"],
    icon: "convert", viability: "full", engine: FF, popular: true,
    related: ["audio-compressor", "video-extract-audio", "audio-channels"],
  },
  {
    id: "audio-compressor", route: "/audio/compressor", category: "audio",
    title: "Compressor de áudio", short: "Comprimir áudio",
    description: "Reduza o tamanho de arquivos de áudio escolhendo a qualidade e compare o tamanho original com o final.",
    keywords: ["comprimir", "reduzir", "tamanho", "áudio", "bitrate"],
    icon: "compress", viability: "full", engine: FF,
    related: ["audio-converter", "audio-channels", "video-compressor"],
  },
  {
    id: "audio-cutter", route: "/audio/cutter", category: "audio",
    title: "Cortador de áudio", short: "Cortar áudio",
    description: "Visualize a forma de onda, marque início e fim e exporte apenas o trecho escolhido.",
    keywords: ["cortar", "aparar", "trecho", "waveform", "onda"],
    icon: "scissors", viability: "full", engine: `${FF} + Web Audio API`, popular: true,
    related: ["audio-ringtone", "audio-converter", "audio-remove-silence"],
  },
  {
    id: "audio-normalize", route: "/audio/normalize", category: "audio",
    title: "Normalizador de volume", short: "Normalizar volume",
    description: "Normalize gravações pelo padrão EBU R128 (LUFS) ou por pico, com limitador para evitar clipping e distorção.",
    keywords: ["normalizar", "volume", "loudness", "lufs", "clipping"],
    icon: "volume", viability: "full", engine: FF,
    related: ["audio-noise-removal", "audio-remove-silence", "audio-compressor"],
  },
  {
    id: "audio-remove-silence", route: "/audio/remove-silence", category: "audio",
    title: "Removedor de silêncio", short: "Remover silêncio",
    description: "Detecte intervalos silenciosos com limite configurável e remova ou encurte os silêncios.",
    keywords: ["silêncio", "remover", "pausas", "podcast"],
    icon: "silence", viability: "full", engine: FF,
    related: ["audio-normalize", "audio-noise-removal", "audio-cutter"],
  },
  {
    id: "audio-channels", route: "/audio/channels", category: "audio",
    title: "Conversor estéreo/mono", short: "Estéreo/Mono",
    description: "Converta estéreo em mono (mixagem ou canal único) e mono em estéreo, escolhendo o formato de saída.",
    keywords: ["mono", "estéreo", "stereo", "canais"],
    icon: "channels", viability: "full", engine: FF,
    related: ["audio-converter", "audio-normalize", "audio-vocal-separator"],
  },
  {
    id: "audio-noise-removal", route: "/audio/noise-removal", category: "audio",
    title: "Removedor de ruído", short: "Remover ruído",
    description: "Reduza chiados e ruídos constantes (ventilador, zumbido de rede elétrica) com filtros de redução de ruído por FFT, totalmente no navegador.",
    keywords: ["ruído", "chiado", "zumbido", "limpar", "denoise", "hum"],
    icon: "noise", viability: "limited", engine: `${FF} (filtros afftdn/anlmdn)`,
    limitation: "Usa redução de ruído espectral clássica (não IA). Funciona bem para ruído constante; ruídos variáveis (vozes ao fundo, trânsito) são pouco reduzidos.",
    related: ["audio-normalize", "audio-remove-silence", "audio-vocal-separator"],
  },
  {
    id: "audio-vocal-separator", route: "/audio/vocal-separator", category: "audio",
    title: "Separador de voz e instrumental", short: "Separar voz",
    description: "Separe aproximadamente a voz e o instrumental de músicas estéreo e exporte as duas faixas.",
    keywords: ["voz", "vocal", "instrumental", "karaokê", "acapella", "separar"],
    icon: "vocal", viability: "limited", engine: "DSP espectral (STFT) em Web Worker",
    limitation: "Demucs (IA) foi avaliado e não é viável no navegador com custo zero (modelo de centenas de MB e vários minutos de CPU por música). Esta versão usa separação espectral do canal central: funciona em mixagens estéreo com voz centralizada; o resultado é aproximado e pode conter vazamentos.",
    related: ["audio-noise-removal", "audio-channels", "audio-converter"],
  },
  {
    id: "audio-ringtone", route: "/audio/ringtone", category: "audio",
    title: "Criador de toques", short: "Criar toque",
    description: "Escolha um trecho de até 40 segundos, aplique fade e exporte como M4R (iPhone) ou MP3/OGG (Android).",
    keywords: ["toque", "ringtone", "celular", "m4r", "iphone", "android"],
    icon: "ringtone", viability: "full", engine: `${FF} + Web Audio API`,
    related: ["audio-cutter", "audio-normalize", "audio-converter"],
  },

  // ───────────── D — LEGENDAS ─────────────
  {
    id: "subtitles-extract", route: "/subtitles/extract", category: "subtitles",
    title: "Extrator de legendas", short: "Extrair legendas",
    description: "Identifique as faixas de legenda embutidas em MKV/MP4, escolha uma faixa e exporte em SRT, VTT ou ASS.",
    keywords: ["extrair", "legenda", "mkv", "faixa", "srt"],
    icon: "subtitles", viability: "limited", engine: FF,
    limitation: "Legendas em imagem (PGS/VobSub de Blu-ray e DVD) não podem ser convertidas em texto sem OCR; elas são identificadas, mas só podem ser exportadas no formato original quando suportado (.sup não é suportado).",
    related: ["subtitles-converter", "subtitles-editor", "media-analyzer"],
  },
  {
    id: "subtitles-converter", route: "/subtitles/converter", category: "subtitles",
    title: "Conversor de legendas", short: "Converter legendas",
    description: "Converta entre SRT, VTT, ASS/SSA, SBV, LRC, TXT e JSON, com ajuste opcional de atraso.",
    keywords: ["converter", "srt", "vtt", "ass", "ssa", "sbv", "lrc", "legenda"],
    icon: "convert", viability: "full", engine: "JavaScript (local)",
    related: ["subtitles-editor", "subtitles-extract", "subtitles-generator"],
  },
  {
    id: "subtitles-generator", route: "/subtitles/generator", category: "subtitles",
    title: "Gerador automático de legendas", short: "Gerar legendas",
    description: "Transcreva o áudio de um vídeo ou áudio com Whisper rodando no seu navegador, edite o resultado e exporte SRT ou VTT.",
    keywords: ["gerar", "transcrever", "whisper", "automático", "legenda", "ia"],
    icon: "sparkles", viability: "heavy", engine: "Whisper (Transformers.js, WebGPU/WASM) + FFmpeg.wasm",
    limitation: "Na primeira vez o modelo (40 MB a 250 MB) é baixado do Hugging Face e fica em cache. Sem WebGPU a transcrição é lenta (pode levar mais que a duração do áudio). Precisão depende do modelo escolhido.",
    popular: true, related: ["subtitles-editor", "subtitles-converter", "subtitles-extract"],
  },
  {
    id: "subtitles-editor", route: "/subtitles/editor", category: "subtitles",
    title: "Editor de legendas", short: "Editar legendas",
    description: "Edite textos e tempos, reorganize blocos, sincronize com o vídeo em uma timeline e exporte em vários formatos.",
    keywords: ["editar", "editor", "sincronizar", "tempo", "legenda"],
    icon: "edit", viability: "full", engine: "JavaScript (local)",
    related: ["subtitles-converter", "subtitles-generator", "subtitles-extract"],
  },

  // ───────────── E — IMAGEM ─────────────
  {
    id: "image-editor", route: "/image/editor", category: "image",
    title: "Editor de imagens", short: "Editar imagem",
    description: "Editor em camadas no estilo Photoshop: grupos, estilos de camada (sombra, brilho, contorno), modos de mesclagem, máscaras e máscaras de recorte, seleções (letreiro, laço, varinha mágica), pincel, borracha, balde, degradê, carimbo, desfoque e subexposição, filtros e ajustes, remoção de fundo com IA local, réguas, guias e grade, projetos salvos. Exporta PNG, JPG, WebP, AVIF, GIF, BMP, TIFF, ICO, SVG vetorial, PDF, AI (Illustrator) e PSD com camadas.",
    keywords: ["editor", "editar", "camadas", "formas", "retângulo", "máscara", "régua", "recortar", "girar", "texto", "brilho", "contraste", "filtro", "imagem", "foto", "pincel", "desenhar", "borracha", "remover fundo", "fundo transparente", "conta-gotas", "photoshop", "grupo", "agrupar", "sombra", "efeitos", "mesclagem", "seleção", "laço", "varinha mágica", "balde", "degradê", "carimbo", "desfoque", "máscara de recorte", "níveis", "matiz", "svg", "pdf", "psd", "ai", "illustrator", "vetor", "exportar"],
    icon: "editor", viability: "full", engine: "Canvas (local)", popular: true,
    related: ["video-extract-frames", "image-thumbnail", "image-compressor"],
  },
  {
    id: "image-converter", route: "/image/converter", category: "image",
    title: "Conversor de imagens", short: "Converter imagem",
    description: "Converta imagens entre PNG, JPG, WebP, AVIF, BMP, GIF, ICO e TIFF, uma ou várias de uma vez.",
    keywords: ["converter", "png", "jpg", "jpeg", "webp", "avif", "ico", "bmp", "imagem"],
    icon: "convert", viability: "full", engine: "Canvas + FFmpeg.wasm (local)", popular: true,
    related: ["image-compressor", "image-resize", "image-thumbnail"],
  },
  {
    id: "image-compressor", route: "/image/compressor", category: "image",
    title: "Compressor de imagens", short: "Comprimir imagem",
    description: "Reduza o tamanho de imagens ajustando a qualidade e compare o original com o resultado lado a lado.",
    keywords: ["comprimir", "reduzir", "otimizar", "imagem", "tamanho"],
    icon: "compress", viability: "full", engine: "Canvas (local)", popular: true,
    related: ["image-converter", "image-resize", "video-compressor"],
  },
  {
    id: "image-resize", route: "/image/resize", category: "image",
    title: "Redimensionador de imagens", short: "Redimensionar imagem",
    description: "Altere as dimensões por pixels ou porcentagem, preservando a proporção ou com medidas personalizadas.",
    keywords: ["redimensionar", "tamanho", "dimensões", "escala", "imagem"],
    icon: "resize", viability: "full", engine: "Canvas (local)",
    related: ["image-compressor", "image-converter", "image-thumbnail"],
  },
  {
    id: "image-thumbnail", route: "/image/thumbnail", category: "image",
    title: "Criador de thumbnails", short: "Criar thumbnail",
    description: "Crie capas para vídeos com fundo, imagens e textos arrastáveis, em tamanhos prontos (YouTube, Shorts, Instagram) ou personalizados.",
    keywords: ["thumbnail", "capa", "miniatura", "youtube", "banner"],
    icon: "thumbnail", viability: "full", engine: "Canvas (local)",
    related: ["image-editor", "video-extract-frames", "image-converter"],
  },

  // ───────────── F — ANÁLISE ─────────────
  {
    id: "media-analyzer", route: "/media/analyzer", category: "media",
    title: "Analisador de mídia", short: "Analisar mídia",
    description: "Descubra formato, codecs, resolução, FPS, bitrate, duração, taxa de amostragem, canais, faixas e metadados de qualquer arquivo.",
    keywords: ["analisar", "ffprobe", "codec", "metadados", "informações", "bitrate", "fps"],
    icon: "analyze", viability: "full", engine: "FFprobe (FFmpeg.wasm, local)", popular: true,
    related: ["video-converter", "subtitles-extract", "video-compressor"],
  },
];

tools.push(...utilityTools);

export const toolsById = Object.fromEntries(tools.map((t) => [t.id, t])) as Record<string, ToolDef>;

export function getTool(id: string): ToolDef {
  const t = toolsById[id];
  if (!t) throw new Error(`Ferramenta desconhecida: ${id}`);
  return t;
}

export function toolsByCategory(cat: CategoryId): ToolDef[] {
  return tools.filter((t) => t.category === cat);
}

export function getCategory(id: CategoryId): CategoryDef {
  return categories.find((c) => c.id === id)!;
}

export const viabilityLabel: Record<ToolDef["viability"], string> = {
  full: "Totalmente viável gratuitamente",
  limited: "Viável com limitações",
  heavy: "Processamento local mais pesado",
  unviable: "Não viável nas condições atuais",
};

/** Busca por nome, descrição e palavras-chave (sem acentos, sem caixa). */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function searchTools(query: string): ToolDef[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored = tools
    .map((t) => {
      const title = normalize(t.title + " " + t.short);
      const hay = normalize([t.description, ...t.keywords, t.category].join(" "));
      let score = 0;
      for (const term of terms) {
        if (title.includes(term)) score += 3;
        else if (hay.includes(term)) score += 1;
        else return { t, score: -1 };
      }
      return { t, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.map((x) => x.t);
}
