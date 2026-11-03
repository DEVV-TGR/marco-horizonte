# Destaques e transições · 2 de novembro de 2026

A página inicial tem agora um quarto capítulo, «Fale connosco. Faça parte.», com dois cartões de destaque: comentários/sugestões/reclamações e recrutamento. Os antigos atalhos pequenos na faixa de contactos foram substituídos por estes percursos principais. A faixa de telefone e Instagram continua disponível abaixo. O endereço `/#contactos` abre o novo capítulo.

«Trabalhe connosco» foi acrescentado ao cabeçalho principal e ao menu móvel. As nove lojas, o folheto e os restantes conteúdos foram conservados. Os cartões ficam em duas colunas no computador e numa coluna no telemóvel, com botões contrastantes e áreas de toque confortáveis.

A transição anterior de opacidade e o uso opcional da API do navegador foram substituídos por uma cortina de marca. O script inicia no head, antes da primeira pintura. A cortina fecha antes de seguir ligações internas para outra página e revela o novo documento depois do conteúdo assíncrono ficar pronto. A espera mínima inicial é 380 ms, a saída dura 240 ms e a revelação 560 ms. Um limite de 5 segundos impede bloqueio permanente se o carregamento falhar.

As âncoras da própria página mantêm a navegação por scroll, sem abrir uma cortina a cada secção. A abertura direta de uma secção é posicionada enquanto a página ainda está coberta, evitando saltos após a revelação. Downloads, PDFs, ligações externas, mailto/tel, novas abas e cliques com modificadores conservam o comportamento normal. Os redirecionamentos de autenticação usam a mesma saída. A preferência por movimento reduzido desativa a cortina. A reposição de uma página em cache limpa o estado de saída anterior.

Verificação: sintaxe dos 25 módulos JavaScript, 14 suites JavaScript e 40 testes Python; navegação real entre a secção, contacto e candidatura; menu móvel; ligação direta `#contactos`; vistas a 320, 390 e 1440 px. Não foi observado overflow horizontal a 320/390 px. Os dados dos formulários não foram submetidos nesta ronda.

Capturas em `qa-20261102/`: `destaques-desktop.jpg`, `destaques-mobile.jpg` e `transicao-cortina.jpg`. As alterações foram verificadas também no servidor local já usado pelo utilizador, na porta 8012. O servidor separado de QA na porta 8013 foi terminado após a verificação; o servidor anterior foi preservado.

A lista de trabalho para passar a produção está em [O que falta para publicar](PARA-PUBLICAR.md). A implementação local não ativa por si só o envio real de e-mails, não aprova os documentos legais e não publica o site num domínio público.
