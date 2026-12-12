> **Registo histórico, anterior à Tarefa 12.** Os comandos do servidor e da preview antigos foram retirados. Para operação atual, seguir o [README](../README.md) e os [guias da Vercel](vercel/README.md).

# Revisão atual — experiência móvel e galeria, 9 de outubro de 2026

## Galeria, navegação e composição móvel — ronda 13 · 09/10/2026

O botão do menu passa de três linhas a um X em 400 ms; a segunda linha desaparece e o painel abre com recorte e entradas curtas dos links. A abertura e o fecho foram confirmados no navegador, mantendo rótulos, Escape e destinos do menu. Os três benefícios aparecem em colunas no telemóvel, com ícone acima do título e descrição. O botão redundante da introdução foi retirado também no computador.

A apresentação fotográfica mostra até quatro fotos, sem legendas nem setas de navegação na pré-visualização. No móvel, o movimento automático avançou de 0 para 243 px; toque, foco e pausa permitem interrompê-lo. «Ver todas as fotos» abre a coleção completa, com grelha e escolha individual. A foto ampliada conserva a proporção, com a legenda imediatamente abaixo: a 390 × 844 px, a imagem terminou aos 514 px e a legenda começou aos 530 px. O gradiente usa cores recolhidas dos píxeis da fotografia, privilegiando tons cromáticos quando existem. Foram confirmados seleção, fotografia seguinte, coleção completa, Escape, restauro de foco e libertação do scroll. A versão desktop também foi verificada a 1440 × 900 px.

O teste da galeria cobre três fotos atuais, limite de quatro na exposição com uma coleção de 25, conteúdo seguro, paletas distintas, predominância de paredes neutras, avanço/retorno automático, pausa, visibilidade, movimento reduzido, foco e limpeza dos observadores. A coleção completa continua a aceitar todas as fotos futuras.

As nove lojas formam uma grelha móvel de 3 × 3 nomes. Os controlos medem pelo menos 44 px de altura. O mapa e o resumo ficam no mesmo bloco, e a seleção enquadra esse bloco inteiro quando cabe na janela. Em 320 × 650 px, incluindo a morada pendente de Rio Mau e as duas ações, o bloco mediu 547,6 px e ficou entre 94,6 e 642,2 px: todas as lojas, o mapa e os botões ficaram visíveis. O scroll-padding do documento é considerado uma única vez. Ecrãs menores ou mapa expandido conservam a alternativa de revelar apenas os detalhes. O teste do explorador cobre ambos os destinos e impede deslocações para um bloco já visível.

O cartão móvel do folheto mede cerca de 574 px em 390 px de largura. O folheto abre numa janela de 76dvh com margens laterais de 12 px, cantos arredondados e o site visível atrás. A 390 × 844 px, a janela mediu 366 × 641,4 px; em 320 × 650 px, 296 × 494 px. Os controlos têm 44 px de altura e não transbordam. Foram confirmados página 2, zoom de 125%, expansão explícita e regresso à janela com Escape antes de fechar.

A fotografia do pão ocupa continuamente a faixa móvel de contactos: fotografia e conteúdo têm os mesmos 450 px de altura. O parallax mantém a imagem dentro da composição. Não houve transbordo horizontal nas verificações de 320, 390 e 1440 px.

Passaram os testes da galeria, explorador, proximidade e validação, a sintaxe dos módulos e o whitespace. Os hashes dos ficheiros do painel, login e servidor de autenticação coincidem com o início desta ronda. Os serviços locais foram retomados em 8011 e 8012 para a revisão. Capturas: `galeria-beneficios-mobile-v13.jpg`, `galeria-zoom-mobile-v13.jpg`, `galeria-zoom-desktop-v13.jpg`, `lojas-mobile-320-v13.jpg`, `folheto-janela-mobile-v13.jpg` e `contactos-mobile-v13.jpg`.

## Entrada, lojas compactas e vista móvel — ronda 12 · 08/10/2026

A barra branca do topo e os atalhos numerados que repetiam o menu foram retirados. Fotografia e faixa contínua cabem na primeira janela; a 320 × 650 px, a faixa termina exatamente aos 650 px. A fotografia móvel ocupa a mesma composição do texto, sem imagem separada nem «09» decorativo. O menu mantém a ordem Horizonte, Folheto, Lojas e Contactos.

Em computador, nove cartões compactos formam uma grelha de 3 × 3 ao lado do mapa. A 1280 × 720 px, ambos medem 440 px de altura e ficam inteiros entre os 162 e 602 px da janela, com Alpendurada selecionada. Hover no cartão Lousada destacou o seu pin; hover no pin Rio Mau destacou o cartão respetivo, sem popups. Os estados longos passam à linha e os favoritos ficam dentro dos cartões. Em tablet, estado e favorito permanecem disponíveis no resumo selecionado.

No móvel, a grelha usa duas colunas e cerca de 507 px, em vez de nove cartões altos. O mapa enquadra a rede através dos limites dos nove pontos, com incrementos de zoom de 0,25; selecionar não salta para zoom 14. A morada, favoritas, ficha e direções aparecem num resumo fora do mapa. A seleção por cartão e por pin foi confirmada; o resumo é deslocado para a janela quando necessário e fechar devolve foco ao cartão sem provocar novo scroll. A 390 × 844 px, o resumo de Alpendurada ficou entre 615 e 828 px após o scroll, com todos os botões visíveis. O botão flutuante de topo é ocultado enquanto o resumo móvel está aberto, para não tapar as ações.

A 1440, 1280, 768, 390 e 320 px, o documento não apresenta transbordo horizontal. Cartões de tablet e botões do resumo foram medidos após corrigir os apertos: scrollWidth e clientWidth coincidem. A navegação manual da galeria móvel avançou cerca de 308,5 px; o folheto abriu a 390 × 844 px, sem transbordo.

O «+» do SVG DevPlus é animado separadamente, com rotação de 90° e transição de 300 ms no hover/foco, seguindo o CSS do Café Avenida. O foco foi confirmado no navegador, com a cor original e a transformação aplicada. Movimento reduzido cancela a rotação.

A pré-visualização adicional em `http://127.0.0.1:8012/` serve o site público em `/site/`, num iframe de 390 × 844 px em computador. O serviço só aceita leitura de recursos públicos; painel, login e autenticação continuam no servidor normal em 8011. Os seis testes de GET/HEAD, rotas, isolamento e bloqueio de recursos privados passaram. O painel e o servidor de autenticação não foram editados nesta ronda.

Passaram os testes Node do explorador, proximidade e validação, a sintaxe dos módulos alterados e a revisão de whitespace. Capturas: `home-mobile-v12.jpg`, `lojas-compactas-desktop-v12.jpg` e `lojas-compactas-mobile-v12.jpg`.

## Faixa da marca e lojas em grelha — ronda 11 · 08/10/2026

A faixa de informações original regressa abaixo do hero. Dois grupos iguais com repetição suficiente cobrem o ecrã durante todo o ciclo; apenas as três mensagens originais entram na árvore de acessibilidade. Pausa ao passar o rato ou focar e apresenta uma faixa estática com movimento reduzido. O header segue a ordem das secções: Horizonte, Folheto, Lojas e Contactos.

As notas temporárias das fotografias, do folheto e do protótipo foram removidas da apresentação pública. O visualizador apresenta «Folheto Marco Horizonte»; os dados e o PDF originais conservam-se. O painel, a autenticação e os seus recursos não foram alterados nesta ronda.

As nove lojas aparecem numa grelha de três colunas em computador, duas em tablet e uma em telemóvel, sem scroll interno. O mapa fica sempre por baixo. Hover e foco destacam cartão e pin nos dois sentidos; o clique abre a localização. A seleção permanece disponível depois de retirar o hover, e pesquisa/reposição removem estados antigos. Os pins da página inicial não ficam ocultos em grupos.

No navegador, os nove cartões e pins carregaram; hover no cartão Lousada destacou o seu pin e hover no pin Rio Mau destacou o seu cartão, com zero popups e sem alterar o scroll. A grelha não tem transbordo a 1440, 768, 390 e 320 px. As três colunas têm cartões da mesma largura, os grupos da faixa medem cerca de 2983 px e a ordem do menu foi confirmada. O botão móvel de Lousada abriu o popup correto. Os testes do explorador, proximidade e validação, a sintaxe e o whitespace passaram.

Capturas: `lojas-grid-desktop-v11.jpg`, `lojas-grid-mobile-v11.jpg`, `faixa-restaurada-desktop-v11.jpg`.

## Movimento integrado na página — ronda 10 · 08/10/2026

A minilogo flutuante e toda a lógica do seu percurso foram removidas. O hero entra por etapas, com atrasos de 0, 75, 150, 225 e 300 ms. Títulos surgem com uma deslocação curta; as fotografias revelam-se com recorte e zoom suaves, separados por 90 ms. Os benefícios entram em sequência e as linhas de capítulo desenham-se. As imagens de campanha têm parallax limitado e a capa do folheto recebe deslocação até 10 px e inclinação até 2 graus durante o scroll. As transições dos botões, navegação, ícones, galeria e apresentação Lista/Mapa completam o movimento.

Conteúdo pendente permanece visível, com opacidade 1 e sem recorte antes da entrada. As animações são canceladas quando a preferência de movimento reduzido muda; os efeitos não deixam frames em repouso. Mapas, formulários e diálogos conservam a geometria. Os testes isolados confirmaram hero, sequência de fotos e benefícios, registo de resultados após refresh, limites do parallax/capa, fallback sem observadores, movimento reduzido e limpeza.

No navegador: zero elementos `.horizon-companion`, entradas iniciais com os cinco atrasos previstos e fotografias com 0/90/180 ms. A inclinação da capa mudou com o scroll; mapas e formulários conservaram translate none. A navegação manual da galeria foi confirmada a 390 px, com 310 px de avanço, sem transbordo horizontal a 1440, 390 e 320 px. O teste do explorador, a sintaxe dos módulos e o whitespace passaram. Capturas: `movimento-conteudo-desktop-v10.jpg`, `movimento-conteudo-mobile-v10.jpg`.

## Exploração de lojas e percurso da minilogo — ronda 9 · 07/10/2026

A secção 03 da página principal é o único lugar de pesquisa e listagem: morada, nove lojas e mapa partilham o mesmo bloco. O convite separado e os dois percursos anteriores foram retirados; as rotas `?pagina=lojas` e `?pagina=encontrar` redirecionam para `#lojas`, conservando a morada quando fornecida. Selecionar uma sugestão ordena todas as lojas por distância, destaca a mais próxima e inclui a origem nas direções; limpar repõe a ordem inicial. Em computador, lista e mapa medem ambos 640 px; no telemóvel, alternam através dos controlos Lista/Mapa.

No navegador, a morada pública «Rua da Igreja, Marco de Canaveses» devolveu sugestões e colocou Mercearia da Cidade em primeiro a cerca de 0,9 km. As nove distâncias foram confirmadas por ordem crescente. Limpar removeu as distâncias e a origem, com Lousada novamente em primeiro. Mapa móvel, popup de Lousada, favoritas, ficha da loja, regresso e rotas antigas foram verificados. Sem transbordo horizontal a 1440, 390 e 320 px. Os testes Node de exploração, proximidade, conteúdo e validação passaram, assim como a sintaxe e o whitespace.

A minilogo usa o símbolo transparente sem disco nem anel. Percorre um caminho fechado com cantos arredondados, uma mola curta e inclinação ligada à direção do scroll; evita controlos e textos, e a saída dos desvios é suavizada. Mantém ocultação para diálogos, menu e mapa expandido, e respeita movimento reduzido. A inversão do percurso e a passagem livre do texto foram verificadas no navegador. Verificações isoladas confirmaram continuidade dos cantos, limites, paragem em cerca de 0,7 s, ausência de frames em repouso e limpeza.

Capturas: `lojas-unificadas-desktop-v9.jpg`, `lojas-unificadas-mobile-v9.jpg`, `logo-percurso-desktop-v9.jpg`.

## Login com fundo decorativo — ronda 8 · 07/10/2026

A fotografia e a camada azul ocupam todo o fundo da página. O formulário fica num cartão claro com borda, sombra e espaçamento próprio; o texto e o símbolo decorativos aparecem diretamente sobre o fundo em computador. Em telemóvel, o cartão fica ao centro e a decoração permanece no fundo. O título do login é o único h1, e a decoração não entra na árvore de acessibilidade.

Verificado no navegador a 1440 × 900, 1280 × 720, 390 × 844 e 320 × 650, sem transbordo horizontal. Palavra-passe visível/oculta, erro de credenciais e atalho de teclado para o e-mail confirmados. A caixa cresce com a mensagem de erro; o scroll permite alcançar todos os controlos em ecrãs baixos. O layout de 1280 × 720 também foi compactado para apresentar o formulário completo sem erro. A autenticação conserva a implementação anterior.

Capturas: `login-fundo-desktop-v8.jpg`, `login-fundo-mobile-v8.jpg`.

## Secção 01 simplificada — ronda 7 · 07/10/2026

A introdução passa a ser vertical: título e, abaixo, parágrafo. A galeria mostra três fotografias numa fila com legendas exteriores, sem cartão envolvente, texto sobre as imagens ou rotação automática. No telemóvel, usa scroll horizontal nativo com pontos de paragem e dois controlos de navegação. Os benefícios ficam numa fila abaixo das fotografias no desktop e numa lista simples em ecrãs pequenos.

O centramento dos três ícones foi medido no navegador: diferença de 0 px entre o centro da caixa e o centro do SVG em ambos os eixos, em desktop e telemóvel. A regra específica de grid corrige a anterior regra de flex aplicada a todos os spans de benefícios. O texto foi confirmado abaixo do título; o documento não tem transbordo horizontal a 1440, 390 e 320 px. Navegação manual da galeria, limites dos botões, teclado, redimensionamento e movimento reduzido foram verificados; sintaxe dos módulos e verificação de whitespace aprovadas.

Capturas: `sobre-simples-desktop-v7.jpg`, `sobre-simples-mobile-v7.jpg`.

## Estética editorial e login — ronda 6 · 07/10/2026

A página inicial foi reconstruída em três capítulos com grelha, numeração e hierarquia comuns. O bloco de benefícios da secção 01 substitui os pequenos elementos soltos da versão anterior. O folheto usa a capa real do PDF numa moldura própria; o mapa e a lista de lojas têm 686 px de altura na revisão desktop, com nomes e controlos maiores. O símbolo MH acompanha o scroll pelos cantos em ecrãs largos, sem receber cliques; os estilos desativam-no com movimento reduzido e com o menu ou folheto abertos.

Verificação no navegador: desktop a 1440 px, tablet a 768 px e telemóveis a 390 e 320 px sem deslocamento horizontal. Capa do folheto real carregada, visualizador aberto e navegação confirmada para «Página 2 de 2» no telemóvel; seleção de Lousada abre o pin e as direções. Login com palavra-passe errada apresenta erro; credenciais de exemplo abrem o painel; terminar sessão no menu móvel invalida o acesso e uma nova visita direta ao painel volta ao login. O controlo de saída também foi acionado com sucesso num ecrã desktop de 1280 × 720 px, com scroll da barra lateral. Num servidor puramente estático, o painel mostra apenas a mensagem de acesso indisponível.

Validação automática: os três scripts Node existentes passaram; sintaxe de todos os módulos JavaScript aprovada. Dez testes de integração cobrem acesso direto GET/HEAD, script de gestão protegido, login/logout, credenciais inválidas/Unicode, limite de tentativas, redirecionamentos, origem dos pedidos, expiração/rotação, ficheiros públicos/privados e credenciais configuráveis.

Para arrancar: `python3 server.py --port 8000`. Conta de demonstração: `developer@gmail.com` / `123456`. A sessão fica num cookie HttpOnly e os conteúdos editados permanecem no navegador. A implantação exige este serviço de autenticação ou um equivalente no alojamento; o painel não abre num servidor puramente estático.

Capturas: `home-editorial-desktop-v6.jpg`, `home-editorial-mobile-v6.jpg`, `home-folheto-v6.jpg`, `login-desktop-v6.jpg`, `login-mobile-v6.jpg`.

## Ronda 5

- Logo horizontal com transparência real, 512 × 186 px; símbolo 192 × 192, favicon 64 × 64 e ícone 180 × 180. Canal alpha com extremos 0–255 e cantos transparentes nos quatro ficheiros. Os originais fornecidos e as duas saídas da edição nativa estão conservados. Prompts em `LOGO-TRANSPARENTE.md`.
- Cabeçalho, rodapé e painel usam o mesmo PNG configurado. Os dois documentos usam o mesmo favicon. No navegador da aplicação, todos os logos carregaram e os fundos CSS dos elementos eram transparentes; a inspeção visual confirmou a ausência do antigo retângulo azul.
- No telemóvel, o menu do painel começa abaixo da barra de 66 px: logo a partir de 94,16 px, inteira e acessível. A 390 × 844, logo do site com 185 × 67,2 px dentro da barra de 76 px, sem transbordo horizontal.
- Na homepage, conteúdo inicial com opacidade 1. Durante o scroll entraram elementos SPAN, H2 e P; os quatro pais de secção conservaram opacidade 1 e transform none. A imagem da entrada passou de deslocamento -2,25 para 9,75 px na inspeção em computador. A inspeção móvel observou deslocamento 2,16 px, sem transbordo.
- Mapa e lista conservaram 630 px de altura. O controlo usa um ciclo coalescido por requestAnimationFrame, eventos passivos e apenas imagens em proximidade da janela. Não substitui a deslocação nativa da página.
- O percurso isolado do agente de movimento confirmou desativação em runtime de animações, parallax e ticker para movimento reduzido; fallback sem IntersectionObserver/ResizeObserver; limpeza do controlador, foco e comportamento móvel. Este percurso é separado da inspeção no navegador da aplicação.
- Painel: entradas de 190–250 ms nos títulos e faixas; cartões com sequência curta, controles ativos e cancelamento de animações ao mudar de espaço ou preferência. Menu móvel inspecionado após corrigir a sobreposição da barra sobre a logo.
- Os três testes Node, a sintaxe de todos os módulos e a revisão das alterações passaram. Recursos e imports atualizados para `20261007-12`.
- Capturas desta ronda: `logo-motion-site-v5.jpg`, `logo-motion-rodape-v5.jpg` e `logo-motion-painel-v5.jpg`.

## Revisão panorâmica anterior — ronda visual v4

## Alinhamento panorâmico e painel expressivo — ronda visual v4

A entrada ocupa toda a largura com a campanha ilustrativa `panorama-frescos-v4`; a composição tem 1942 × 809 px, com variantes de 1024 × 427 e 1600 × 667 px e PNG original conservado. A introdução organiza o texto em duas colunas antes da galeria ampla; os contactos usam uma faixa de pão e catálogo/pesquisa têm cabeçalhos de campanha. O prompt completo está em `IMAGENS-PANORAMA.md`.

O mapa e a lista da secção 03 acompanham a mesma altura. A medição no navegador da aplicação a 1280 e 1440 px confirmou 630 px nos dois cartões, diferença de 0 px no topo e no fundo, nove linhas e zero transbordo horizontal. A selecção da loja 09 abriu a informação correspondente e manteve as coordenadas correctas no link Google Maps. Os pares de resultados/mapa em computador também passaram a medição final de alinhamento.

O painel usa barra lateral azul escura, acentos laranja, indicadores coloridos, progresso da rede em azul e fotografias largas. As áreas de folheto, lojas e dados incluem a faixa editorial de pão. Os indicadores continuam calculados sobre os dados disponíveis, sem estatísticas fictícias de visitantes.

O visualizador foi revisto para usar a classe `is-fullscreen`, modo nativo opcional num elemento HTML elegível e recálculo de dimensões em alterações de ecrã, conservando a página e o zoom. A chamada anterior sobre `<dialog>` não era elegível segundo a [norma Fullscreen](https://fullscreen.spec.whatwg.org/#dom-element-requestfullscreen). Os resultados desta implementação estão registados abaixo, separados dos testes de folheto das rondas anteriores.

### Percurso final no navegador da aplicação v4

- Homepage a 1280 e 1440 px: mapa e lista com 630 px, diferença de 0 px no topo e no fundo. Homepage, pesquisa e catálogo passaram a 390 px sem transbordo horizontal.
- Pesquisa a 1440 × 900: «Rua da Igreja» devolveu 12 sugestões. A opção de Marco de Canaveses apresentou três resultados, com Mercearia da Cidade em primeiro a aproximadamente 1,5 km. Resultados e mapa mediram 878,39 px de altura, com diferença de 0 px no topo e no fundo e zero transbordo horizontal.
- Catálogo a 1440 e 390 px: nove lojas e zero transbordo horizontal. Os rodapés das primeiras duas filas em computador tiveram o mesmo nível dentro de cada fila; a terceira fila não foi medida durante a animação.
- Folheto no painel a 1440 px: formulário e cartão de pré-visualização mediram 854,67 px de altura, com os extremos superiores e inferiores coincidentes.
- Painel a 1280 × 800: o PDF de exemplo abriu por `/data/folheto-fornecido.pdf`. A resolução anterior a partir de `/painel/` foi corrigida.
- Ecrã inteiro: o visualizador passou de aproximadamente 1228,8 × 752 para 1280 × 800, com origem em 0,0. A página PDF cresceu de 816 × 576,6 para 884 × 624,7, conservando a proporção de aproximadamente 1,415 e sem recorte.
- Página 2 e zoom a 125% conservaram-se. O primeiro Escape saiu do ecrã inteiro e manteve o documento aberto; o segundo fechou-o, restaurou o foco no botão `overview-preview` e repôs o scroll da página.
- O navegador da aplicação usou a alternativa de expansão por CSS; o modo Fullscreen nativo não foi activado neste percurso.
- Os quatro espaços do painel passaram a 390 × 844 sem transbordo horizontal. Nove cartões de lojas, mudança para Horários, campos com 16 px e avanço da pré-visualização da página 1 para a 2 foram confirmados.
- A capa da homepage renderizou a primeira página do PDF real, com carregamento diferido. Em telemóvel, a imagem tinha 640 px de largura e a moldura aproximadamente 287,2 × 202,95, proporção 1,415; o estado ficou pronto e o botão abriu o documento completo.

Capturas finais a 1280 × 720: [panorama-site-desktop-v4.jpg](panorama-site-desktop-v4.jpg), [painel-desktop-v4.jpg](painel-desktop-v4.jpg) e [mapa-alinhado-desktop-v4.jpg](mapa-alinhado-desktop-v4.jpg).

### Visualizador — Chrome isolado

O agente do visualizador executou um percurso separado em Chrome headless. Confirmou o modo nativo sobre o elemento HTML com o diálogo visível, a alternativa quando o pedido nativo é recusado, a mesma instância PageFlip durante o redimensionamento e a conservação da página 2/zoom a 125% a 980 × 700. Confirmou também Escape em duas etapas, restauro do foco/scroll, saída do modo nativo no fecho e cancelamento. Um PDF vertical local de seis páginas foi verificado a 390 × 844, com renderização diferida, proporção preservada e página 5 a 125%. Estes resultados são do Chrome isolado, não do navegador da aplicação.

### Verificações de fonte e recursos v4

- Os imports locais e as imagens referidas pelo site e pelo painel existem; os descritores de largura dos `srcset` literais coincidem com as dimensões reais dos ficheiros. O grafo de módulos e as referências CSS/JS dos dois documentos usam a versão final `20261007-10`.
- Panorama principal: 1942 × 809 px; variantes: 1024 × 427 e 1600 × 667 px, confirmadas nos ficheiros.
- Os três conjuntos `node tests/validate.mjs`, `node tests/nearest.mjs` e `node tests/content-store.mjs`, a sintaxe dos módulos e a revisão das alterações passaram depois dos ajustes finais desta ronda.
- A capa real usa `js/flyer-preview.js`, PDF.js 4.10.38 compatível com o visualizador, limite de pixels de renderização e libertação do documento após gerar a imagem. Em falha, apresenta uma mensagem e conserva o botão para abrir o PDF.
- Contrastes dos pares sólidos verificados: azul `#142B59` sobre pêssego `#FFB77D` 8,11:1; azul sobre laranja `#EF7D32` 5,03:1; branco sobre azul 13,82:1; rótulo `#425E85` sobre branco 6,62:1; botão secundário `#405F89` sobre branco 6,53:1; texto de navegação `#D2E0F2` sobre azul 10,32:1. Estes pares cumprem o mínimo AA para texto normal da [WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
- O pequeno complemento de rótulo foi escurecido para `#62758F`: contraste de 4,71:1 sobre branco, acima do mínimo AA para texto normal. Estas medições não equivalem a uma auditoria completa sobre fundos fotográficos.

## Percursos e verificações anteriores desta data

As secções seguintes registam resultados anteriores à ronda visual v4. Continuam a documentar o motor de moradas e os dados, mas as capturas e os testes visuais prévios não substituem a verificação do novo layout ou do novo ecrã inteiro.

## Pesquisa Esri e percursos simplificados

- Homepage: zero campos de morada; convite liga a `?pagina=encontrar`; «Conheça a sua loja» liga ao catálogo.
- Catálogo `?pagina=lojas`: nove cartões, zero campos de morada/nome e zero seletores de zona/serviço. A ligação «Ver Lousada no mapa» aproxima, abre o popup correto e leva o mapa ao ecrã.
- Pesquisa `?pagina=encontrar`: um campo de morada, uma ação principal e GPS como alternativa discreta. Não há seletor de zona, botões de exemplo, expansão de país ou filtros de loja.
- Esri World Geosearch: `Rua da Igreja` devolveu 12 sugestões reais, incluindo diferentes freguesias de Marco de Canaveses e Penafiel; seleção da primeira resolveu as coordenadas e calculou as três lojas mais próximas.
- `Rua de Santa Catarina 312, Porto`: uma sugestão após filtrar a localidade explícita; seleção com setas/Enter confirmou porta 312, código 4000-443 e Rio Mau como loja mais próxima (22,9 km em linha reta).
- Botão Pesquisar com `4630-286`: código exato, Mercearia da Cidade como primeira loja (0,1 km), com origem/destino no link de direções.
- `Rua da Igreja, Lisboa`: duas ruas em Lisboa, sem limitação à região do Porto.
- Pesquisa inexistente: mensagem sem resultados e sem loja próxima inventada. Apagar a morada remove os resultados anteriores.
- Link antigo `?pagina=lojas&morada=4630-286`: redirecionamento confirmado para encontrar, preservando o texto.
- Telemóvel 390 × 844: pesquisa com 12 sugestões, seleção por toque, mapa expandido/fechado com Escape e menu do catálogo confirmados. Pesquisa e catálogo sem transbordo horizontal; catálogo mantém nove cartões numa coluna.
- Os resultados do motor são temporários na página; não são guardados em localStorage/IndexedDB. Moradas interpoladas, ruas e códigos postais são assinalados como aproximados.

`node tests/nearest.mjs` foi reescrito para o contrato Esri (sugestões/magicKey, localidade explícita, portas, códigos postais, precisão, país e coordenadas). Os três conjuntos de testes passaram; a sintaxe dos módulos e a revisão de alterações passaram.

O GPS não foi acionado para recolher a localização real do utilizador nesta revisão. A disponibilidade futura e a cobertura de todas as portas não são garantidas pelo motor externo.

Capturas atuais: `pesquisa-simplificada.jpg`, `pesquisa-simplificada-mobile.jpg`, `catalogo-nove-lojas.jpg`.

## Campanha de imagem — ronda v3, 7 de outubro de 2026

A implementação desta revisão usa duas imagens ilustrativas de campanha criadas com a ferramenta nativa ImageGen: `frescos-campanha-v3` na entrada e `padaria-campanha-v3` na capa visual do folheto e na área de contactos. Não são fotografias de lojas; os textos alternativos e as legendas de campanha identificam o carácter ilustrativo. Os prompts completos estão em `IMAGENS-CAMPANHA.md`.

Ambas têm originais PNG conservados e derivados JPEG de 1536, 1024 e 640 px. A entrada e a área de contactos têm `srcset`, dimensões explícitas e descodificação assíncrona. A entrada tem prioridade alta; contactos e capa usam carregamento diferido. A capa usa a variante de 640 px. Os ficheiros referidos na integração existem na pasta `assets/`.

O logo fornecido é conservado e tem um derivado de 466 px com aproximadamente 71 KB, cerca de 81% menor do que o PNG de 377 KB anterior. As variantes de 640 px pesam aproximadamente 83 KB para os frescos e 124 KB para o pão; a selecção efectiva depende do tamanho e da densidade do ecrã.

A galeria usa três versões editoriais com IA a partir das fotografias de arquivo fornecidas pela marca. O crédito e os textos alternativos indicam tratamento ilustrativo. Os originais permanecem intactos; os cartões comerciais nas versões finais são deliberadamente ilegíveis. Os espaços e grupos de produtos são reconhecíveis nas referências, mas detalhes finos podem ser reinterpretados, pelo que as versões não documentam inventário, preços ou uma loja específica. A primeira ronda foi rejeitada por alterar texto comercial. Os seis prompts, as referências, os resultados e a decisão final estão em `IMAGENS-RETOQUE.md`.

As três variantes JPEG de 1024 px da galeria somam cerca de 747 KB, aproximadamente 76% menos do que os três PNG de origem. Têm variantes de 640 px e resolução integral, `srcset`, dimensões reservadas, carregamento diferido e descodificação assíncrona. O recorte de interface anterior está desactivado nas versões tratadas, porque os controlos sobrepostos foram retirados na edição. A auditoria confirmou que os três PNG originais não têm alterações e que todas as imagens e variantes referidas pelo site, painel e configuração da galeria existem. Depois desta integração, os três testes e a sintaxe de todos os módulos voltaram a passar.

## Painel v3 — estrutura e verificações

A visão geral separa localização, contactos e horários de confirmação manual. Com os dados de origem, os indicadores mostram 7 localizações, 7 contactos e 8 horários completos: 22 de 27 grupos de informação preenchidos. Não são estatísticas de visitantes nem confirmação automática dos dados.

A edição de lojas usa separadores de localização, contactos/serviços e horários. Um campo inválido num separador oculto é apresentado antes da mensagem de validação. Existem estado de alterações por guardar, rascunhos entre secções, cópia do horário de segunda-feira para terça a sexta e reposição dos dados originais. A confirmação manual ou correcção de morada limpa a indicação postal pendente dessa loja.

A pré-visualização do folheto adapta-se à proporção real das páginas e permite navegar antes de guardar. O documento completo pode ser aberto antes de definir as datas, identificado como folheto em preparação. As miniaturas são reaproveitadas com um limite global de 12 imagens em memória; os documentos PDF são libertados depois de renderizar a página pedida.

O agente do painel confirmou em Chrome headless os fluxos de edição, gravação, recarga e reposição de lojas, o fluxo de PDF, exportação e reposição de dados. Os quatro espaços de gestão passaram a 390 px sem transbordo horizontal ou erros de página, assim como a sintaxe e `tests/content-store.mjs`. A inspecção de fonte confirmou pintura de miniaturas por `drawImage`, proporção real, controlo de validação entre separadores e indicadores calculados a partir dos dados. A verificação visual final no navegador da aplicação está registada abaixo.

## Verificação visual — ronda v3 no navegador da aplicação

- Homepage a 1280 px e 390 px sem transbordo horizontal. A imagem principal selecionou as variantes de 1024 px e 640 px, respectivamente; a legenda permaneceu visível, sem sobreposição.
- Galeria na imagem 2 de 3: variante de 640 px carregada, recorte de interface desactivado e crédito editorial «Tratamento ilustrativo a partir de fotografias fornecidas pela marca» correcto.
- Contactos em telemóvel: imagem de pão de 640 px carregada e largura do documento igual aos 390 px do ecrã.
- Painel a 1280 px: pré-visualização da página 1 para a página 2 na proporção horizontal original, aproximadamente 1,415. Datas de 7 a 13 de outubro e estado de rascunho apresentados correctamente.
- Editor de lojas: abertura do separador Horários e navegação por ArrowRight para Localização confirmadas.
- Painel a 390 px: menu móvel, nove cartões da rede, campos de folheto com 16 px e ausência de transbordo horizontal confirmados.
- Os testes no navegador da aplicação não guardaram alterações. O estado local manteve zero lojas editadas; os testes de gravação e reposição foram executados separadamente no Chrome headless pelo agente do painel.

Capturas desta revisão: `imagens-renovadas-mobile.jpg`, `contactos-renovados-mobile.jpg`, `painel-renovado-desktop.jpg` e `painel-renovado-mobile.jpg`. Os módulos e recursos do site/painel usam a versão de cache `20261007-4`.

## Verificações anteriores — histórico

Os percursos de Photon, zona manual, grelha/filtros e homepage com campo de morada descritos abaixo pertencem à versão anterior e foram substituídos nesta revisão.

# Validação da revisão — 30/09/2026

- JSON válidos; nove IDs/slugs únicos; fontes associadas a todas as lojas.
- Testes de intervalos, fecho, turnos noturnos, exceções e validade do folheto: passaram.
- Contrastes de texto azul, laranja escuro, texto principal e secundário sobre branco: AA.
- Homepage verificada a 1440 px e 390 px; a 390 px não existe deslocamento horizontal.
- Fotografias da marca, novo slogan, nove lojas e assinatura DevPlus integrados.
- Dados públicos sujeitos a confirmação. Não foram inventados serviços, e-mails nem coordenadas.
- O folheto real continua indisponível; o visualizador usa o PDF de exemplo.

As imagens de pré-visualização estão nesta pasta.

Pesquisa por «Vila Boa» devolveu uma loja. Página Boelhe apresentou morada, telefone clicável, horário, mapa e serviços por loja. Folheto carregou a página 1 de 4 em modo móvel. Sem erros de consola observados nestes percursos. Rodapé revisto visualmente em telemóvel.

## Revisão de 01/10/2026

Nove coordenadas válidas e links de origem validados nos dados. Mapa da homepage com nove marcadores; popup de Lousada com direções para as coordenadas corretas. Galeria: troca automática observada, pausa e avanço manual de 01/03 para 02/03 verificados. Recorte CSS exclui controlos laterais do Instagram.

Verificação móvel a 390 px sem overflow; botões da galeria funcionais. Rio Mau: um pin no mini-mapa e direções para 41.051987,-8.365503. Listagem: nove pins, filtro «Vila Boa» reduz para uma loja e um pin. Sem erros de consola observados.

## Painel e PDF horizontal

PDF fornecido inspecionado: duas páginas de 842 × 595 pontos; ambas renderizadas e revistas no visualizador. Navegação para página 2 de 2 confirmada. Teste completo do painel: seleção de PDF, validação, gravação em IndexedDB, pré-visualização via URL blob e confirmação do botão de folheto ativo no site. Exemplo reposto no fim do teste.

Grelha final: nove cartões, três colunas de igual largura a 1440 px. Link Waze ausente na página de Lousada. Folheto horizontal verificado a 390 px, com navegação, zoom e acesso ao original. Estilos finais do painel revistos em computador.

## Proximidade — 02/10/2026

Testes de distância (Haversine): distância nula, referência de 1 grau no equador e ordenação a partir das coordenadas das nove lojas aprovados. Pesquisa real por Marco de Canaveses e Lousada devolveu escolhas, destacou a loja mais próxima e produziu direções com origem/destino. Limpar localização repôs a ordenação original. A 390 px a largura total permaneceu 390 px. Nenhum novo erro de consola observado na revisão final; corrigida a animação do mapa durante substituições rápidas. Transição curta configurada com 1 s de espera + 0,5 s de saída, remoção aos 1500 ms.

## Autocomplete e Google Maps — 02/10/2026

Pesquisa real validada sem clicar no botão: Rua de Santa Catarina (Porto), Avenida da República (Gaia), Rua de Brito Capelo (Matosinhos), Rua de Camões (Baião) e código postal 4630-286 (Marco de Canaveses). Menos de três caracteres apresenta instrução. Teclas ArrowDown, Enter e Escape verificadas; seleção por clique preenche o campo e calcula a mais próxima. A 390 px não existe overflow horizontal.

Clique em «Como chegar» da loja Lousada abriu outro separador, preservando a página de origem. Botão do destaque também tem target=_blank. Testes de distância, parâmetros de Portugal/preferência regional, códigos postais/freguesias, duplicados e coordenadas inválidas passaram. Geolocalização implementada com tratamento de permissões/erros; não foi recolhida a posição real do utilizador durante os testes.

Pesquisa sem correspondência apresentou a mensagem PT-PT prevista. Sem erros de consola no percurso final.

## Pesquisa regional reforçada — 06/10/2026

Pesquisa por concelho, limite de 40 sugestões, expansão de abreviaturas e prioridade a ruas/Porto/proximidade das lojas. Teste real «R. da Igreja» em Marco de Canaveses devolveu cinco resultados; seleção por teclado identificou Livração a cerca de 2,4 km em linha reta. A 390 px não existe overflow horizontal; consola sem erros no percurso. Testes automatizados de geocodificação, ordenação, distâncias e dados passaram. Captura: pesquisa-regional.png. A rua específica do utilizador ainda não foi identificada, pelo que não se confirma a sua cobertura. A disponibilidade de ruas depende da base Photon/OpenStreetMap.

## Revisão da demonstração — 06/10/2026

A revisão introduz uma nova apresentação para a homepage, a pesquisa de lojas, o mapa, as páginas de loja e o painel. Fotografias específicas de lojas e serviços só aparecem quando estão efetivamente associados à loja. O filtro de serviços fica oculto quando não há serviços atribuídos; o catálogo do painel não equivale a disponibilidade em todas as lojas.

### Verificações automatizadas

- `node tests/validate.mjs`: nove lojas e slugs únicos, correspondência entre os nove pins e os destinos dos links Maps, intervalos de abertura, turnos noturnos, exceções, horários incompletos ou inválidos, datas reais do calendário, validade inclusiva do folheto, URLs seguras e contrastes da paleta configurada.
- `node tests/nearest.mjs`: Haversine, ordenação por distância, parâmetros das APIs, abreviaturas, concelho, ruas e códigos postais, números de porta, deduplicação por proximidade e resultados locais das lojas.
- `node tests/content-store.mjs`: persistência das alterações de lojas, conservação da identidade e dos dados originais, reposição, rejeição de dados corrompidos e tratamento de quota.
- Verificação da sintaxe dos módulos alterados: aprovada.
- Contrastes verificados: azul `#173C72` sobre branco 10,90:1; laranja de texto `#AB4212` sobre branco 5,97:1; texto `#142B59` sobre creme `#FAF8F4` 13,03:1; texto secundário `#627087` sobre creme 4,73:1. Estes pares cumprem AA para texto normal.

### Percursos confirmados no navegador

- Homepage em computador: apresentação e captura verificadas, sem mensagens de erro na consola.
- Pesquisa real por «Rua de Santa Catarina 312, Porto»: resultado com número de porta exato, seleção por Enter, nove lojas ordenadas por distância e Rio Mau em primeiro a aproximadamente 22,8 km em linha reta. As direções incluem a origem selecionada e as coordenadas do destino.
- Mapa com agrupamentos: dois grupos de três e duas lojas, mais quatro pins individuais, somam as nove lojas. Clicar num grupo aproxima o mapa e revela as lojas; selecionar Sobretâmega pelo controlo «Ver no mapa» abre o pin e a informação correspondentes. O reset fecha a informação aberta e repõe os grupos. Uma pesquisa sem resultados seguida de «Limpar filtros» restaura as nove lojas.
- Favoritas: guardar Lousada, ativar o filtro e obter uma loja; remover a favorita e obter zero; desativar o filtro e voltar às nove lojas.
- Limpar localização: remove a origem e a ordenação por distância.
- Telemóvel com 390 px: homepage e listagem sem deslocamento horizontal; largura do documento igual à largura do ecrã. Menu abre os links de navegação.
- Painel e site: alterar a descrição de Lousada, guardar, abrir a página pública e confirmar a alteração; repor pelos controlos do painel e confirmar zero alterações locais no resumo. A revisão conserva os dados originais. Captura: `docs/demo-painel.jpg`.
- Folheto em telemóvel: abertura na página 1 de 2, avanço para 2 de 2, zoom a 125%, reposição a 100% e fecho. O scroll e o foco de origem são restaurados. Sem erros de consola neste percurso.

Captura móvel desta revisão: `docs/demo-mobile.jpg`. Os imports dos módulos do site e do painel usam a mesma versão `20261006-4`, para que a demonstração carregue as alterações em conjunto.

### Limites e dados ainda por confirmar

O site deve ser aberto por um servidor HTTP local ou HTTPS. O painel guarda PDFs neste navegador e origem através de IndexedDB e guarda alterações de lojas localmente; não existe autenticação, publicação remota ou partilha automática com outros visitantes. Uma mudança de navegador, dispositivo ou endereço pode apresentar os dados originais. O painel permite exportar as lojas e descarregar o PDF local.

Mapas, pesquisa de moradas, fontes e bibliotecas do PDF dependem de ligação à Internet. O agrupamento de pins próximos usa Leaflet.markercluster 1.5.3 como melhoria opcional: raio de 35 px, sem cobertura ao passar o rato e marcadores individuais a partir do zoom 14. A origem pesquisada fica fora dos grupos. Se o plugin demorar mais de 2,5 s ou falhar, o mapa apresenta marcadores normais. A pesquisa tenta recuperar moradas do Photon e pode apresentar lojas conhecidas como alternativa quando o fornecedor falha. Uma rua, localidade ou código postal não confirma um número de porta; a interface identifica pontos aproximados. As distâncias apresentadas são geográficas, sem estimativa de condução. Geolocalização requer HTTPS ou localhost e permissão do navegador.

As nove coordenadas mantêm os pontos fornecidos pela marca. Rio Mau continua sem morada postal; Livração tem apenas a estrada N312; Lousada e Sobretâmega têm códigos postais incompletos; outras moradas podem carecer de complemento postal. A morada de Vila Boa de Quires que indicava Vila do Conde foi retirada da apresentação e substituída pela localidade coerente com o ponto, com rua e código postal explicitamente pendentes. O horário desta loja continua por confirmar. Não foram inventadas ruas, números, serviços ou contactos para preencher estas lacunas.

O PDF de exemplo continua identificado como exemplo sem validade comercial. Uma gravação no painel só é anunciada como folheto atual dentro das datas definidas.

Verificação histórica — 6 de outubro: homepage e painel a 390 px sem transbordo horizontal; menus móveis anunciam abertura/fecho corretamente; pausa, retoma e seleção direta da terceira fotografia confirmadas. Capturas dessa revisão: `demo-desktop.jpg`, `demo-mobile.jpg`, `demo-painel.jpg` e `demo-mapa.jpg`. Os três testes e a sintaxe de todos os módulos voltaram a passar após esses ajustes.


## Revisão de 14 de outubro de 2026

Resultados atuais, limites, capturas reais e estrutura final: [ENTREGA-20261014.md](ENTREGA-20261014.md). Verificados 13 suites JavaScript, 31 testes Python e 112 recursos HTTP nos dois servidores. Preservados os 184 ficheiros de origem e as chaves/formatos locais; a cópia integral de recuperação está fora do conteúdo servido. Os registos anteriores abaixo/acima são históricos e não substituem a matriz e os limites da revisão atual.
