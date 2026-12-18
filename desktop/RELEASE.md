## MediaTools para Windows 1.1.1

Baixe o **MediaTools-Setup-1.1.1.exe** abaixo, em "Assets", e execute. O assistente instala o programa, cria os atalhos e abre o MediaTools no final. Não é preciso instalar mais nada: o yt-dlp e o FFmpeg já vêm junto.

**Diferença para a versão online** (<https://mediatools-one.vercel.app>): no app, "Vídeo por link" e "Recortar por link" aceitam páginas do YouTube, Vimeo, TikTok, Instagram e outros sites, sem limite de tamanho, porque usam o yt-dlp e o FFmpeg do seu computador. As demais ferramentas são as mesmas do site. A comparação completa está no [README](https://github.com/Arthurrsm/mediatools#duas-versões-online-e-app-para-windows).

- Requer Windows 10/11 de 64 bits. Ocupa cerca de 580 MB instalado.
- O instalador não tem assinatura digital. Se aparecer "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**.
- O yt-dlp se atualiza sozinho toda vez que o aplicativo abre.
- O MediaTools avisa quando sai uma versão nova e se atualiza sozinho (botão "Atualizar agora"), sem precisar baixar o instalador. Também dá para procurar a qualquer momento pelo botão de versão no topo do aplicativo, pela tecla F7 ou em Ajuda → Procurar atualizações (o menu aparece ao apertar Alt).

**Novidades da 1.1.1** (correções e ajustes):
- **Ícone ⓘ de ajuda** nos campos que não são óbvios: passe o mouse ou toque para ver para que o campo serve. Por exemplo: o Identificador do Pix (só letras e números, sem espaços), correção de erros do QR Code, loudness, bitrate, taxa de amostragem, FPS, modelo das legendas automáticas, modo de mesclagem, juros e outros.
- **Campos numéricos só aceitam números:** campos de números inteiros (largura, altura, quantidades) não aceitam letras, vírgula ou ponto; campos decimais (valores, porcentagens, durações) aceitam uma vírgula ou um ponto. O Identificador do Pix remove espaços e acentos enquanto você digita, o que fazia o texto aparecer emendado no app do banco. O conversor de bases só aceita os dígitos da base escolhida, e o código de barras só os caracteres do tipo escolhido.
- **Editor de vídeo:** corrigido um erro interno ao abrir a página.

**1.1.0:**
- **Conversor de arquivos**, no estilo do iLovePDF: envie o arquivo, escolha o formato e converta. PDF ↔ Word, Word/Excel/PowerPoint/ODT/RTF/TXT/Markdown → PDF, Excel ↔ CSV/JSON, JPG/PNG/WebP/HEIC/PSD ↔ PNG/JPG/WebP/SVG/PDF, PDF → imagens, MP4 → MP3, vídeo → GIF, legendas e mais. Se a conversão não for possível (por exemplo, áudio → vídeo), o conversor explica o motivo.
- **Ferramentas de PDF:** juntar, dividir e organizar páginas (arrastar, girar e excluir).
- **50 utilitários** no menu "Utilitários": contador de caracteres, localizar e substituir, maiúsculas/minúsculas, letras diferentes, comparar textos, código binário, Morse, Base64, hash, cifras, número por extenso, gerador e leitor de QR Code (com Pix e Wi-Fi), código de barras, senhas, CPF/CNPJ, sorteador, calculadoras (porcentagem, regra de três, idade, datas, horas, IMC, juros), conversor de unidades, CEP, moedas, cronômetro e bloco de notas.
- **Correção:** no Gerador de QR Code, a prévia agora fica sempre do mesmo tamanho na tela. O controle "Tamanho" muda só o arquivo baixado (PNG e também SVG, que antes ignorava esse valor). A prévia do Gerador de código de barras também passou a caber na caixa, sem rolar para o lado.

Desde a 1.1.0, a numeração segue o padrão *maior.menor.correção*: o último número muda em correções, o do meio em novidades e o primeiro em mudanças completas do aplicativo. A 1.0.16 foi uma prévia desta versão.

**1.0.15:** atualizações no modelo do Chrome, do Firefox e do VS Code:
- **Em segundo plano:** quando sai uma versão nova, o MediaTools baixa sozinho, sem interromper o que você está fazendo. O botão do topo mostra "Baixando… %".
- **Só o que mudou:** em vez de baixar o instalador inteiro (cerca de 190 MB), o app baixa só os pedaços que mudaram. Numa versão típica, isso dá poucos MB (no teste, 2,5 MB). Se algo der errado, ele baixa o instalador completo. O arquivo final é sempre conferido.
- **Você escolhe quando instalar:** quando o download termina, aparece "Atualização pronta" e o botão vira "Reiniciar para atualizar". Se preferir continuar usando, a atualização é instalada quando você fechar o programa.

**1.0.14:** no editor de vídeo, um clipe arrastado agora encosta direitinho no clipe vizinho. Antes, ele às vezes travava um pouco antes, deixando um vão, mesmo sem nada no caminho. Isso acontecia com vídeos cuja duração não fecha num quadro exato, como 10,034 s. Se o mouse passar do ponto, o clipe para colado no vizinho em vez de voltar para onde estava. As teclas , e . também respeitam isso.

**1.0.13:** no editor de vídeo, selecione vários clipes de uma vez **clicando numa área vazia da linha do tempo e arrastando um retângulo** (com Shift ou Ctrl, soma à seleção). A linha do tempo rola sozinha quando o retângulo chega na borda. Depois, arraste qualquer clipe selecionado para mover todos juntos. Também há:
- **Shift+End:** seleciona tudo depois do cursor, em todas as faixas. **Shift+Home** seleciona tudo antes dele.
- **. e ,:** movem a seleção 1 quadro para a frente ou para trás. **Shift+. e Shift+,** movem 1 segundo.
- As mesmas opções aparecem no menu Editar.

**1.0.12:** novo sistema de atualização, no padrão usado pelos aplicativos feitos em Electron (electron-builder + electron-updater). Ele corrige três problemas:
- **"Verifique a internet" sem motivo.** O botão de atualizações dava esse erro quando a consulta ao GitHub falhava. Agora o app lê um arquivo da última versão publicada, sem o limite de consultas da API do GitHub. Quando não há versão nova, ele diz "Você já está com a versão mais recente". O aviso de internet só aparece quando realmente não há conexão.
- **O app não abria de novo depois de atualizar.** O instalador agora aparece com a barra de progresso. Ao terminar, abre o MediaTools sozinho.
- **"A pasta mt/ não foi encontrada".** Esse erro aparecia ao abrir o app antes de o instalador terminar. Agora, se você abrir durante a atualização, o app avisa que está sendo atualizado e espera.

A atualização da 1.0.11 para esta versão ainda usa o sistema antigo: depois de clicar em "Atualizar agora", aguarde de 1 a 2 minutos sem abrir o programa. Ele abre sozinho no fim. Se preferir, baixe e rode o instalador desta página. As próximas atualizações já usam o sistema novo.

**1.0.11:** corrige o erro "No player URL available" no Processador de vídeos por link. Ele aparecia quando o YouTube bloqueava os modos de acesso "TV" e fazia o app parar antes de tentar os outros modos e os cookies. Agora o app tenta todos os modos e, se o YouTube não liberar, explica o motivo e oferece adicionar os cookies. Além disso, o **yt-dlp se atualiza sozinho toda vez que o aplicativo abre**. Enquanto isso, o Processador e o Recortador de vídeos por link mostram o aviso "Atualizando o yt-dlp…", e os downloads começam assim que a atualização termina.

**1.0.10:**
- **Cookies opcionais no Processador de vídeos por link:** quando o YouTube (ou outro site) recusa o acesso sem login, aparece logo abaixo do erro a opção de adicionar os cookies do navegador: escolha o arquivo cookies.txt (ou o JSON do Cookie-Editor) ou deixe o yt-dlp ler direto do Firefox, Chrome, Edge e outros. Os cookies ficam só no seu computador e só são usados quando o site bloquear. Dá para trocar ou remover em "Cookies" nas informações do vídeo.
- **Editor de vídeo com fundo transparente:** marque "Transparente" em Fundo (painel da linha do tempo) e exporte em WebM: o vídeo sai com canal alfa (VP9/VP8), pronto para usar sobre outros vídeos no Premiere, After Effects, DaVinci Resolve, OBS etc.

**1.0.9:** o "Processador de vídeos por link" não pede mais cookies. Quando o YouTube responde com a verificação anti-robô ("Sign in to confirm you're not a bot… use --cookies"), o MediaTools tenta sozinho outros modos de acesso do yt-dlp, sem login e sem cookies, e lembra qual funcionou. Se todos forem recusados, mostra uma explicação em português do que fazer.

**1.0.8:** botão de **atualizações** no topo do aplicativo, ao lado do tema: mostra a versão instalada e procura atualizações com um clique (ou F7). Quando há versão nova, ele fica verde ("Atualizar para …"), mesmo que você tenha fechado o aviso. A busca automática agora começa mais cedo e tenta de novo se a internet ou o GitHub não responderem na abertura.

**1.0.7:** botão **Tela cheia** em todas as ferramentas, incluindo os editores de vídeo e de imagem: esconde o cabeçalho do MediaTools e deixa só a ferramenta ocupando a tela. Para sair, use o botão "Sair da tela cheia", Esc ou Ctrl+Shift+F.

**1.0.6:** corrige o erro "spawn EBUSY" ao atualizar pelo aplicativo (o Windows ou o antivírus ainda estava com o instalador baixado aberto). Agora o MediaTools espera o arquivo ser liberado antes de instalar. Se a atualização da 1.0.4 para a 1.0.5 falhou com esse erro, tente de novo em Ajuda → Procurar atualizações ou instale esta versão pelo instalador.

**1.0.5:** novo **editor de vídeo completo** (Vídeo → Editor de vídeo): linha do tempo com várias trilhas e sequências, dividir/aparar/arrastar com ímã, quadros-chave, cerca de 48 efeitos e filtros, 27 transições, títulos animados, formas, máscaras, chroma key, camadas de ajuste, velocidade e reverso, congelar quadro, estabilizar e melhorar vídeo, efeitos de áudio e de voz, narração pelo microfone, efeitos sonoros, legendas automáticas, texto para fala, salvamento automático do projeto e exportação em MP4, WebM, MOV, GIF, WAV, MP3, M4A e PNG.

**1.0.4:** atualização automática pelo próprio aplicativo (baixa, confere o arquivo e reinstala em segundos), e o editor de imagens exporta em SVG (vetorial), PDF, AI (Illustrator), PSD (Photoshop, com camadas e grupos), AVIF, GIF, BMP, TIFF e ICO, além de PNG, JPG e WebP. Quem está na 1.0.3 ou anterior precisa instalar esta versão uma vez pelo instalador; depois disso as próximas chegam sozinhas.

**1.0.3:** editor de imagens no estilo Photoshop: grupos de camadas (Ctrl+G), estilos de camada (sombra projetada, sombra interna, brilho externo, contorno, sobreposição de cor/degradê), modos de mesclagem, máscara de recorte (Ctrl+Alt+G), seleções com letreiro retangular/elíptico, laço e varinha mágica (apagar, preencher, traçar, cortar, máscara e camada via cópia), balde de tinta, degradê, carimbo, desfoque/nitidez/borrar, subexposição/superexposição/esponja, menu Filtro e Ajustes (desfoque gaussiano e de movimento, nitidez, ruído, mosaico, níveis, matiz/saturação, equilíbrio de cores, posterizar, limiar, vinheta e outros), rasterizar, mesclar para baixo, mesclar visíveis, achatar, grade e barra de menus.

**1.0.2:** editor de imagens bem mais completo: pincel, borracha não destrutiva (máscara da camada), conta-gotas, triângulo e estrela, remoção de fundo com IA local, seleção de várias camadas com alinhamento, copiar e colar camadas, menu do botão direito, zoom com Ctrl + roda, tamanhos de tela prontos e salvar/abrir projeto. A remoção de fundo baixa um modelo de cerca de 7 MB na primeira vez (precisa de internet só nesse momento).

**1.0.1:** corrige o erro "O servidor interno não respondeu" na primeira abertura.

Componentes: yt-dlp (Unlicense), FFmpeg (GPL; código-fonte em https://github.com/yt-dlp/FFmpeg-Builds), Electron (MIT).
