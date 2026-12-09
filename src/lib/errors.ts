/** Tratamento centralizado de erros: converte qualquer falha em mensagem clara em português. */
export class AppError extends Error {
  constructor(message: string, public code: string = "app_error", public details?: string) {
    super(message);
    this.name = "AppError";
  }
}

export class CancelledError extends AppError {
  constructor() { super("Operação cancelada.", "cancelled"); }
}

export function isCancelled(e: unknown): boolean {
  return e instanceof CancelledError || (e instanceof Error && /terminate|abort|cancel/i.test(e.message));
}

const known: [RegExp, string][] = [
  [/out of memory|memory access out of bounds|Cannot enlarge memory|Array buffer allocation failed|RangeError: .*(Array|buffer)/i,
    "Faltou memória para processar este arquivo no navegador. Tente um arquivo menor, uma resolução menor ou feche outras abas."],
  [/Invalid data found when processing input|moov atom not found|could not find codec parameters/i,
    "O arquivo parece corrompido ou em um formato não reconhecido."],
  [/Decoder .* not found|Unknown decoder|no decoder/i, "O codec deste arquivo não é suportado pelo FFmpeg.wasm."],
  [/Encoder .* not found|Unknown encoder/i, "O formato de saída escolhido não é suportado neste navegador."],
  [/does not contain any stream|Output file .* does not contain any stream|matches no streams/i,
    "O arquivo não contém a faixa necessária (por exemplo, não há áudio ou vídeo)."],
  [/Failed to fetch|NetworkError|Load failed/i, "Falha de rede ao baixar um recurso. Verifique sua conexão e tente novamente."],
  [/QuotaExceeded/i, "O armazenamento do navegador está cheio."],
];

export function toUserMessage(e: unknown): string {
  if (e instanceof AppError) return e.message;
  const msg = e instanceof Error ? e.message : String(e);
  for (const [re, text] of known) if (re.test(msg)) return text;
  return `Não foi possível concluir a operação. ${msg ? `Detalhe: ${msg.slice(0, 300)}` : ""}`.trim();
}
