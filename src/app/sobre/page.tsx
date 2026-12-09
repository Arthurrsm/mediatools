import type { Metadata } from "next";
import Link from "next/link";
import { tools, viabilityLabel, getCategory } from "@/lib/tools/catalog";
import { siteConfig } from "@/config/site";
import { limits } from "@/config/limits";

export const metadata: Metadata = { title: "Como funciona e limitações", description: `Como o ${siteConfig.name} processa arquivos no navegador, limites e ferramentas com restrições.`, alternates: { canonical: "/sobre" } };

export default function About() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-bold">Como funciona</h1>
      <div className="mt-6 space-y-4 text-muted">
        <p>O {siteConfig.name} executa as ferramentas <strong className="text-text">dentro do seu navegador</strong>, usando o FFmpeg compilado para WebAssembly (FFmpeg.wasm), o modelo de transcrição Whisper (Transformers.js), Canvas e Web Audio. Seus arquivos não são enviados para nenhum servidor: o processamento usa o processador e a memória do seu próprio dispositivo.</p>
        <p>O site é hospedado gratuitamente e não possui servidores de processamento. A única função de servidor consulta informações de links (metadados) e, quando a origem não permite download direto pelo navegador, repassa arquivos de fontes autorizadas em pequenos pedaços.</p>
      </div>
      <h2 className="mt-10 text-xl font-bold">Limites práticos</h2>
      <ul className="mt-4 list-disc space-y-2 pl-6 text-muted">
        <li>Arquivos de mídia: até {limits.maxFileMBDesktop / 1000} GB em computadores e {limits.maxFileMBMobile} MB em celulares/tablets. O WebAssembly de 32 bits limita a memória a cerca de 2 GB por aba.</li>
        <li>A recodificação de vídeo roda em uma única thread (sem exigir cabeçalhos especiais), então é mais lenta que programas instalados. Operações sem recodificação (cortar no modo rápido, remover áudio, juntar vídeos compatíveis, converter entre containers) são quase instantâneas.</li>
        <li>Na primeira utilização o motor (~31 MB) é baixado e fica em cache. O modelo Whisper (40 a 250 MB) é baixado apenas no gerador de legendas.</li>
        <li>Transcrição: até {limits.maxTranscribeMinutes} minutos. Separação de voz: até {limits.maxSeparateMinutes} minutos.</li>
        <li>Navegadores recomendados: Chrome, Edge, Firefox ou Safari atualizados.</li>
      </ul>
      <h2 className="mt-10 text-xl font-bold">Matriz de viabilidade</h2>
      <div className="mt-4 overflow-x-auto rounded-card border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs uppercase text-muted"><tr><th className="p-3">Ferramenta</th><th className="p-3">Categoria</th><th className="p-3">Classificação</th><th className="p-3">Motor</th></tr></thead>
          <tbody>
            {tools.map((t) => (
              <tr key={t.id} className="border-t border-border align-top">
                <td className="p-3"><Link href={t.route} className="font-medium text-brand hover:underline">{t.title}</Link>{t.limitation && <p className="mt-1 text-xs text-muted">{t.limitation}</p>}</td>
                <td className="p-3 text-muted">{getCategory(t.category).title}</td>
                <td className="p-3">{viabilityLabel[t.viability]}</td>
                <td className="p-3 text-muted">{t.engine}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
