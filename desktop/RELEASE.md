## MediaTools para Windows 1.0.2

Baixe o **MediaTools-Setup-1.0.2.exe** abaixo, em "Assets", e execute. O assistente instala o programa, cria os atalhos e abre o MediaTools no final. Não é preciso instalar mais nada: o yt-dlp e o FFmpeg já vêm junto.

**Diferença para a versão online** (<https://mediatools-one.vercel.app>): no app, "Vídeo por link" e "Recortar por link" aceitam páginas do YouTube, Vimeo, TikTok, Instagram e outros sites, sem limite de tamanho, porque usam o yt-dlp e o FFmpeg do seu computador. As demais ferramentas são as mesmas do site. A comparação completa está no [README](https://github.com/Arthurrsm/mediatools#duas-versões-online-e-app-para-windows).

- Requer Windows 10/11 de 64 bits. Ocupa cerca de 580 MB instalado.
- O instalador não tem assinatura digital. Se aparecer "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**.
- O yt-dlp se atualiza sozinho uma vez por dia.

**Novidades da 1.0.2:** editor de imagens bem mais completo: pincel, borracha não destrutiva (máscara da camada), conta-gotas, triângulo e estrela, remoção de fundo com IA local, seleção de várias camadas com alinhamento, copiar e colar camadas, menu do botão direito, zoom com Ctrl + roda, tamanhos de tela prontos e salvar/abrir projeto. A remoção de fundo baixa um modelo de cerca de 7 MB na primeira vez (precisa de internet só nesse momento).

**1.0.1:** corrige o erro "O servidor interno não respondeu" na primeira abertura.

Componentes: yt-dlp (Unlicense), FFmpeg (GPL; código-fonte em https://github.com/yt-dlp/FFmpeg-Builds), Electron (MIT).
