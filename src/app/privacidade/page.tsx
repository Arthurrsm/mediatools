import type { Metadata } from "next";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = { title: "Privacidade e termos de uso", description: "Como seus arquivos são tratados e regras de uso.", alternates: { canonical: "/privacidade" } };

export default function Privacy() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-muted">
      <h1 className="text-3xl font-bold text-text">Privacidade e termos de uso</h1>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-text">Seus arquivos</h2>
        <p>Os arquivos que você seleciona são processados localmente no seu navegador e não são enviados aos servidores do {siteConfig.name}. Os arquivos temporários ficam apenas na memória da aba e são descartados ao terminar cada operação ou ao fechar a página.</p>
        <p>Exceções, sempre iniciadas por você: (1) ao analisar um link, o endereço é enviado à nossa função de servidor para ler informações públicas; (2) se a origem do link não permitir download direto, o arquivo passa pelo nosso proxy em pedaços, sem ser armazenado; (3) no gerador de legendas, o modelo Whisper é baixado do Hugging Face — o seu áudio continua no seu dispositivo.</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-text">Dados coletados</h2>
        <p>Não há contas, cookies de rastreamento ou banco de dados. A hospedagem pode registrar dados técnicos de acesso (como IP e horário) para segurança e limite de requisições.</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-text">Uso responsável</h2>
        <p>Use as ferramentas apenas com conteúdo que você tem direito de usar. O {siteConfig.name} não contorna DRM, criptografia, restrições de acesso ou termos de serviço de plataformas, e não oferece download de vídeos do YouTube, Vimeo ou outras plataformas que não autorizam essa prática.</p>
      </section>
    </div>
  );
}
