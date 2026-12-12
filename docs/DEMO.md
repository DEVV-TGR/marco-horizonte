> **Registo histórico, anterior à Tarefa 12.** Os comandos do servidor e da preview antigos foram retirados. Para operação atual, seguir o [README](../README.md) e os [guias da Vercel](vercel/README.md).

# Demo Marco Horizonte — ronda 13 · 9 de outubro de 2026

## Abrir

Na pasta do projeto, execute `python3 server.py --port 8011`.

- [Site](http://127.0.0.1:8011/)
- [Pesquisa, lojas e mapa](http://127.0.0.1:8011/#lojas)
- [Login](http://127.0.0.1:8011/login/)
- [Painel](http://127.0.0.1:8011/painel/)

Use o mesmo navegador e endereço para o site e painel. `localhost` e `127.0.0.1` são origens diferentes.

Para demonstrar o telemóvel num computador, execute também `python3 preview_mobile.py --port 8012` noutro terminal e abra a [vista móvel](http://127.0.0.1:8012/). A moldura contém o site real numa vista de 390 × 844 px, com os recursos públicos servidos na mesma origem em `/site/`. Num telefone, a moldura é removida e o site usa a largura disponível. Este servidor é apenas de consulta: não serve painel, login ou APIs de autenticação. O acesso à gestão abre o serviço normal em 8011, sem alterar o painel ou a proteção existente. As alterações locais feitas no painel em 8011 ficam nessa origem e não são partilhadas com 8012.

## Apresentação atual

A entrada começa no cabeçalho principal, sem a antiga barra branca. A fotografia e a faixa de mensagens foram ajustadas à primeira vista da página. Os três atalhos numerados que repetiam o menu foram retirados; o cabeçalho mantém Horizonte, Folheto, Lojas e Contactos. Na vista móvel, a fotografia integra-se continuamente na composição e o «09» decorativo desapareceu. O botão do menu transforma as três linhas num «X» e apresenta as ligações num painel abaixo do cabeçalho.

A secção 01 apresenta a pré-visualização de até quatro fotografias, sem legendas. Existem três fotografias nesta demo; a grelha aberta por «Ver todas as fotos» mostra todas as imagens configuradas e admite futuras fotografias sem esse limite. No telemóvel, a pré-visualização avança automaticamente, com pausa e respeito por movimento reduzido. Selecionar uma imagem abre a fotografia ampliada, com a legenda por baixo e um degradê calculado a partir das cores da imagem. Os três benefícios mantêm três colunas no telemóvel. O botão «Conheça a sua loja» foi removido desta secção em computador e telemóvel; Lojas continua disponível no cabeçalho.

O folheto ocupa menos espaço na página principal móvel. Em orientação vertical, o documento abre numa janela sobre o site, com 12 px de margem lateral e até 76% da altura disponível, limitada a 720 px, controlos para folhear e o fundo da página ainda visível. «Ecrã inteiro» expande o documento por escolha do utilizador. A fotografia de contactos mantém-se como fundo contínuo da secção também no telemóvel. O painel não foi alterado nesta ronda.

Em computador, a secção das lojas conserva a grelha compacta de 3 × 3 junto ao mapa. No telemóvel, as nove lojas passam a um seletor de 3 × 3 apenas com os nomes, em cartões de 48 px e com áreas de toque de pelo menos 44 px. Seletor, mapa e resumo foram compactados para partilharem uma única vista depois de escolher a loja. O destaque entre cartões e pins funciona nos dois sentidos. A loja selecionada aparece num resumo fora do mapa, sem popup nem salto de zoom. Fichas, direções e favoritas continuam disponíveis.

O «+» da DevPlus no rodapé roda 90° em 300 ms ao passar o rato ou focar o crédito, seguindo a animação do [Café Avenida](https://avenidacafe.pt/). O movimento reduzido cancela a rotação, tal como os restantes efeitos da página. As notas temporárias de imagens e de folheto foram removidas da apresentação pública.

## Roteiro sugerido (5 minutos)

1. Mostre a entrada panorâmica, a faixa de mensagens em movimento e a galeria. Na vista móvel em 8012, abra e feche o menu para mostrar a transformação do botão em «X», observe a sequência de fotografias e pause-a. Abra «Ver todas as fotos» e selecione uma imagem para mostrar a legenda abaixo da fotografia e o fundo que acompanha as suas cores.
2. A capa do folheto mostra a primeira página do PDF real. Abra-o na vista móvel para mostrar a janela sobre o site, avance uma página, aumente o zoom e escolha «Ecrã inteiro». Escape regressa ao visualizador; um segundo Escape fecha e devolve o foco ao botão de origem.
3. Abra «Lojas» no cabeçalho ou «Encontre a sua loja» na entrada: ambos chegam à secção 03 da página inicial. Em computador, as nove lojas e o mapa partilham a mesma vista; passe por um cartão e pelo respetivo pin para demonstrar o destaque nos dois sentidos. No telemóvel, mostre os nove nomes na grelha de 3 × 3 e selecione uma loja para ver o resumo junto ao mapa. Mostre também a ficha e as direções.
4. Na mesma secção, escreva `Rua da Igreja`: as sugestões distinguem as localidades e freguesias; escolha uma para destacar a loja mais próxima e ordenar as nove lojas por distância. Limpe a morada para repor a ordem inicial. Demonstre também `Rua de Santa Catarina 312, Porto` e `4630-286`. A localidade escrita tem prioridade sobre a preferência automática pela região. Pode escolher pelo teclado ou por toque. Os links de direções incluem a morada selecionada como origem.
5. No painel, mostre o estado da rede e os grupos de informação preenchidos. Em «Lojas e moradas», use os separadores de localização, contactos e horários; pode copiar o horário de segunda-feira para os restantes dias úteis. Guarde uma alteração e atualize o site.
6. Em «Folheto digital», selecione um PDF, confira as páginas na pré-visualização e abra o documento completo. Defina título e validade e guarde. Em «Dados e definições», exporte as lojas e descarregue o PDF para levar os conteúdos consigo.

## Percursos

- `#lojas`: pesquisa de morada, nove lojas e mapa na página principal.
- `?pagina=lojas` e `?pagina=encontrar`: aliases que redirecionam para `#lojas`.
- Links antigos com `morada=...` conservam o texto em `?morada=...#lojas`.

## O que é real

As nove lojas e as coordenadas vêm dos dados existentes e dos pontos Google Maps fornecidos pela marca. A pesquisa é feita com sugestões e geocodificação do Esri ArcGIS World Geocoding Service; as distâncias são calculadas sobre as coordenadas, em linha reta. As direções abrem Google Maps com o destino e, quando disponível, a origem selecionada.

As favoritas, as alterações às lojas e os PDFs persistem no navegador. As moradas pesquisadas e respetivas coordenadas não são guardadas no armazenamento do navegador. As métricas do painel contam os dados efetivamente presentes; não são estatísticas de visitantes. O painel exige login: adminlogin / 123456. O servidor valida a sessão e bloqueia o acesso direto sem autenticação. As alterações continuam locais; não existe servidor de edição ou publicação remota nesta demo.

## Confirmações ainda necessárias

- Rio Mau: falta a morada postal; as direções funcionam com o ponto da loja.
- Vila Boa de Quires: a anterior morada indicava Vila do Conde e não concordava com o ponto fornecido. Foi retirada. É apresentada a localidade, com indicação de rua/código postal por confirmar.
- Lousada e Sobretâmega: códigos postais incompletos; Livração: morada pouco detalhada.
- Horários, contactos e serviços devem ser confirmados pela marca; o painel permite completá-los.
- O PDF de exemplo é de arquivo, sem validade comercial; não representa ofertas atuais.
- Mapas, pesquisa, fontes e biblioteca PDF precisam de Internet. O motor Esri não garante todas as ruas ou portas nem disponibilidade contínua. Resultados de rua, código postal ou morada interpolada são identificados como aproximados. A pesquisa usa Portugal, com preferência automática pela região e sem limites geográficos que ocultem outras localidades.

## Identidade e imagem

A composição panorâmica `assets/panorama-frescos-v4.jpg`, criada com a ferramenta nativa ImageGen, é usada na entrada. Tem 1942 × 809 px, com variantes de 1024 e 1600 px e PNG original conservado. A zona azul calma permite que o texto permaneça em HTML, sem palavras ou preços incorporados na imagem. O recorte e a composição adaptam-se à vista móvel.

A imagem `assets/padaria-campanha-v3.jpg` continua na faixa larga de contactos e nas áreas de gestão do painel. Tem 1536 × 1024 px, com variantes de 640 e 1024 px. As composições de campanha são ilustrativas e não representam uma loja específica ou promoções reais; esta informação mantém-se na documentação, sem comentários temporários no site. A capa da secção do folheto é renderizada a partir do PDF apresentado, na proporção original.

A galeria continua separada da campanha. Usa três tratamentos editoriais com IA a partir das fotografias de arquivo fornecidas pela marca: `interior-retocada-v3`, `fruta-retocada-v3` e `garrafeira-retocada-v3`. As legendas aparecem abaixo da fotografia ampliada, sem texto na pré-visualização. A grelha completa acompanha todas as fotografias configuradas, incluindo futuras adições; atualmente existem estas três. A antiga nota temporária sobre o tratamento foi retirada do site. Os espaços e grupos de produtos foram mantidos; os cartões comerciais antigos ficam deliberadamente ilegíveis e os detalhes finos podem ter sido reinterpretados. Estas imagens não documentam ofertas, inventário ou uma loja individual. Os originais fornecidos ficam intactos.

O logo mantém a identidade fornecida e usa a versão transparente `assets/logo-marco-horizonte-transparente-v5.png`. A imagem principal tem prioridade de carregamento; as imagens abaixo da entrada podem carregar à medida que se aproximam do ecrã.

Os prompts finais completos, a ferramenta usada e a decisão sobre as versões estão em [IMAGENS-PANORAMA.md](IMAGENS-PANORAMA.md), [IMAGENS-CAMPANHA.md](IMAGENS-CAMPANHA.md) e [IMAGENS-RETOQUE.md](IMAGENS-RETOQUE.md). A primeira ronda de retoque foi rejeitada por alterar texto comercial e não está integrada no site. As campanhas anteriores `frescos-hero-v2` e `frescos-campanha-v3` permanecem no arquivo.

## Histórico: alinhamento e painel v4

Na ronda v4, a secção 03 em computador usava mapa e lista com 630 px de altura e os mesmos extremos, verificados a 1280 e 1440 px. Essa apresentação da página pública foi substituída pela grelha compacta descrita acima. No painel, formulário e pré-visualização do folheto acompanham a mesma altura. O painel reforça o azul escuro e o laranja, com indicadores coloridos, progresso da rede em azul e fotografias largas nas secções; não foi alterado nesta ronda.

O ecrã inteiro expande o visualizador e adapta a página sem perder a posição ou o zoom. Usa o modo nativo quando disponível e mantém uma alternativa que ocupa o ecrã no navegador. O percurso final no navegador da aplicação confirmou expansão, página 2 a 125%, saída com Escape, fecho e restauro do foco; o modo nativo foi verificado separadamente em Chrome. Os resultados desta ronda estão em `VALIDACAO.md`.

## Verificação

`node tests/validate.mjs` — dados, coordenadas e destinos, horários, exceções, datas, URLs e contrastes.

`node tests/nearest.mjs` — sugestões Esri, seleção por magicKey, prioridade da localidade, porta, código postal exato, precisão, deduplicação, coordenadas e distâncias.

`node tests/content-store.mjs` — persistência, identidade das lojas, reposição, dados inválidos e quota.

`node tests/explorer.mjs` — ordenação das lojas, grelha e ligações da pesquisa unificada.

`python3 -m unittest discover -s tests -p 'test_*.py'` — autenticação do painel e rotas, recursos públicos e isolamento da pré-visualização móvel.

As verificações de navegador, capturas atuais e limites detalhados estão em `VALIDACAO.md`. As capturas históricas v4 são [panorama-site-desktop-v4.jpg](panorama-site-desktop-v4.jpg), [painel-desktop-v4.jpg](painel-desktop-v4.jpg) e [mapa-alinhado-desktop-v4.jpg](mapa-alinhado-desktop-v4.jpg), a 1280 × 720. As capturas anteriores permanecem no arquivo desta pasta.

## Referências do motor de pesquisa

A demo usa o endpoint público do geocoder World com `forStorage=false`, apenas para pesquisa temporária. A documentação da Esri descreve [pesquisa simples anónima](https://developers.arcgis.com/python/latest/guide/tutorials/search-for-an-address/), [sugestões](https://developers.arcgis.com/rest/geocode/suggest/) e [resolução da morada](https://developers.arcgis.com/rest/geocode/find-address-candidates/). Para uma publicação comercial, confirmar a modalidade de acesso e os limites aplicáveis à conta de produção.

## Histórico: logo e movimento — ronda 5

O cabeçalho, o rodapé e o painel já usam a logo transparente. Os ícones do navegador foram uniformizados. Ao percorrer a página, repare na entrada dos títulos e dos cartões, no movimento ligeiro das fotografias e nas transições dos controlos. O conteúdo da entrada fica visível de imediato e o movimento reduzido é respeitado. No painel móvel, a logo permanece inteira abaixo da barra superior.

Edição e ficheiros: `LOGO-TRANSPARENTE.md`. Capturas: `logo-motion-site-v5.jpg`, `logo-motion-rodape-v5.jpg` e `logo-motion-painel-v5.jpg`.
