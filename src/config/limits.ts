/**
 * Limites de processamento local. O FFmpeg.wasm roda em WebAssembly de 32 bits,
 * com teto teórico de ~2 GB de memória para o processo inteiro (entrada +
 * saída + buffers). Os valores abaixo deixam margem de segurança.
 */
export const limits = {
  /** Acima disso o usuário é avisado de que pode faltar memória. */
  warnFileMB: 500,
  /** Desktop: limite rígido por arquivo de mídia processado pelo FFmpeg. */
  maxFileMBDesktop: 2000,
  /** Celular/tablet (ou navegador com pouca memória): limite rígido. */
  maxFileMBMobile: 400,
  /** Imagens processadas via Canvas. */
  maxImageMB: 80,
  maxImageMegapixels: 120,
  /** Legendas (arquivos de texto). */
  maxSubtitleMB: 10,
  /** Transcrição (Whisper) — áudio é reamostrado para 16 kHz mono em memória. */
  maxTranscribeMinutes: 60,
  /** Separação de voz (DSP) — sinal estéreo decodificado inteiro em memória. */
  maxSeparateMinutes: 10,
  /** Juntador de vídeos */
  maxMergeFiles: 20,
  /** Extrator de frames */
  maxFrames: 300,
  /** Divisor de vídeos */
  maxSplitParts: 100,
} as const;

export const ffmpegCoreVersion = "0.12.10";
