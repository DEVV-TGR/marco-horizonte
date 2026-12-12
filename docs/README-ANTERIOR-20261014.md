> **Registo histórico, anterior à Tarefa 12.** Os comandos do servidor e da preview antigos foram retirados. Para operação atual, seguir o [README](../README.md) e os [guias da Vercel](vercel/README.md).

# Marco Horizonte — demo

## Atualização de 14 de outubro de 2026

Revisão de design, contactos diretos, privacidade e segurança concluída localmente. Mantida a arquitetura HTML/CSS/JavaScript + Python, as alterações anteriores e o design aprovado do painel. Sem publicação.

- [Entrega, estrutura final, testes, capturas e limites](docs/ENTREGA-20261014.md).
- [Inventário de dados](docs/INVENTARIO-DADOS.md) e [fontes/decisões legais](docs/ENQUADRAMENTO-LEGAL.md).
- [Lista para pedir à empresa](docs/DADOS-A-PEDIR-EMPRESA.md) e configuração pública central `data/legal.json`.
- [Modo partilhado opcional, contas individuais, migração e backup](docs/BACKEND-SEGURANCA.md).

As demos normais continuam locais; o conteúdo partilhado no servidor é ativado explicitamente com `MH_CONTENT_MODE=server`. As chaves antigas e o trabalho guardado no navegador são conservados. O mapa carrega automaticamente ao entrar na área visível da página. A pesquisa Esri funciona diretamente no campo (sugestões a partir de três caracteres após 450 ms de pausa, ou submissão); o GPS continua dependente de «Usar a minha localização» e da permissão do navegador. Fontes e bibliotecas são locais. Os documentos legais são rascunhos visíveis, sem dados empresariais inventados.

Neste ajuste, passaram cinco suites JavaScript e sete testes da preview móvel; a faixa termina no fundo da primeira vista nos cinco tamanhos móveis verificados. Capturas e resultados na adenda do relatório. Verificação da entrega inicial: **13 suites JavaScript, 31 testes Python e 112 recursos HTTP aprovados**. O relatório identifica os limites, incluindo a verificação manual do zoom nativo a 200% e a configuração de produção por concluir.


Site com página inicial, catálogo das nove lojas, pesquisa de morada, mapas, folheto digital e painel local protegido por login.

## Abrir

Na pasta do projeto: `python3 server.py --port 8011` (Python 3.9 ou superior, sem dependências).

O servidor de demonstração valida o acesso ao painel. Uma hospedagem apenas estática não disponibiliza o serviço de login; o painel fica bloqueado nesse caso.

- [Página inicial](http://127.0.0.1:8011/)
- [Pesquisa, lojas e mapa](http://127.0.0.1:8011/#lojas)
- [Login](http://127.0.0.1:8011/login/)
- [Painel](http://127.0.0.1:8011/painel/)

Conta de demonstração: **developer@gmail.com** · palavra-passe **123456**.

Para a vista móvel, abra outro terminal e execute `python3 preview_mobile.py --port 8012`. A [pré-visualização móvel](http://127.0.0.1:8012/) apresenta o site num iframe real de **390 × 844 px** em computador. Num telefone, a moldura desaparece e a vista usa a largura disponível. O serviço serve apenas a página pública e os seus recursos, na mesma origem; não disponibiliza login, painel ou APIs de autenticação. «Área de gestão» abre o painel normal em 8011. O servidor principal e o seu controlo de acesso mantêm-se independentes. As alterações locais guardadas em 8011 não são partilhadas com a origem 8012.

## Histórico da página pública — ronda 13 · 9 de outubro de 2026

A página começa diretamente no cabeçalho principal, com a navegação Horizonte, Folheto, Lojas e Contactos. A barra branca de informações no topo e os três atalhos repetidos abaixo da entrada foram removidos. A composição inicial e a faixa contínua de mensagens foram ajustadas à primeira vista da página. No telemóvel, a fotografia integra-se na mesma composição, com um recorte contínuo, sem a imagem isolada nem o «09» decorativo. O botão do menu anima a passagem entre três linhas e um «X» e abre a navegação num painel abaixo do cabeçalho.

As três secções mantêm a numeração e uma grelha comum. Na secção 01, o parágrafo aparece abaixo do título e a pré-visualização apresenta até quatro fotografias, sem legendas sobre as imagens. Há três fotografias disponíveis nesta demo. No telemóvel, a sequência avança automaticamente, com controlo para pausar e respeito pela preferência de movimento reduzido. «Ver todas as fotos» abre uma grelha com todas as fotografias configuradas, sem o limite da pré-visualização. Selecionar uma fotografia abre a vista ampliada, com a legenda abaixo da imagem e um degradê obtido das cores da própria fotografia.

Os três benefícios mantêm três colunas também no telemóvel. O botão «Conheça a sua loja» foi retirado da secção 01 em ambos os formatos; o acesso a Lojas continua no cabeçalho. A secção do folheto ficou mais compacta no telemóvel e conserva a capa real do PDF. Ao abrir o documento em orientação vertical, o visualizador móvel aparece numa janela com 12 px de margem lateral e até 76% da altura disponível, limitada a 720 px, deixando o site visível no fundo. O modo de ecrã inteiro continua disponível por ação explícita. A fotografia de contactos passou a integrar o fundo contínuo dessa secção na vista móvel. As notas temporárias de imagens, protótipo e folheto foram retiradas da apresentação pública; os ficheiros originais e a sua documentação permanecem conservados. Estas alterações são da página pública; o painel mantém a sua apresentação.

O movimento integra-se no conteúdo: entrada escalonada da composição inicial, revelação das fotografias em sequência, linhas dos capítulos, parallax das imagens e ligeira inclinação da capa. Botões, ícones e controlos respondem à interação. A minilogo flutuante foi removida. No rodapé, apenas o «+» da marca DevPlus roda 90° em 300 ms ao passar o rato ou focar o crédito, como no [Café Avenida](https://avenidacafe.pt/). As animações respeitam movimento reduzido, e os mapas, formulários e diálogos mantêm a sua geometria.

## Acesso ao painel

O painel exige uma sessão validada pelo servidor, incluindo acesso direto ao HTML e ao módulo de gestão. A sessão fica num cookie HttpOnly, expira ao fim de oito horas e é invalidada ao terminar sessão ou reiniciar o servidor. Cinco tentativas por minuto limitam os pedidos de login. As credenciais não são distribuídas nos ficheiros públicos.

Para substituir a conta de exemplo, defina `MH_ADMIN_EMAIL` e `MH_ADMIN_PASSWORD` no ambiente do servidor. Com um proxy HTTPS, conserve o Host e defina `MH_SECURE_COOKIE=1`. A conta é partilhada nesta demonstração; um lançamento público precisa de credenciais próprias e integração do servidor com o alojamento.

## Pesquisa, lojas e mapa — ronda 13

A pesquisa de morada existe na secção `#lojas` da página principal: um campo, um botão de pesquisa e localização do dispositivo como alternativa. Não existem interruptores de ativação/desativação. As coordenadas do dispositivo servem apenas o cálculo local de distâncias e não são enviadas aos fornecedores do mapa/pesquisa. Usa sugestões Esri, sem selecionar uma zona. A localidade escrita tem prioridade sobre a preferência automática pela região. Selecionar uma morada ordena as nove lojas por distância, destaca a mais próxima; os links de direções incluem apenas o destino da loja. Limpar a morada repõe a ordem inicial e remove as distâncias e a origem do cálculo local.

Em computador, as nove lojas formam uma grelha compacta de **3 × 3 cartões ao lado do mapa**, para que todas as lojas e os seus pins possam ser vistos juntos, sem scroll dentro da listagem. No telemóvel, a seleção passou a uma grelha **3 × 3 apenas com os nomes**, com cartões de 48 px e áreas de toque de pelo menos 44 px. A grelha, o mapa e o resumo da loja selecionada foram compactados para partilharem uma única vista depois da seleção, conservando os dados completos na ficha da loja. A composição em computador mantém-se.

Passar o rato ou focar um cartão destaca o respetivo pin; passar pelo pin destaca o cartão. A seleção apresenta a loja num resumo fora do mapa, com acesso à ficha e às direções. O mapa conserva a visão da rede, sem popup nem saltos de zoom ao selecionar uma loja. As fichas, direções e favoritas mantêm-se disponíveis. As rotas antigas `?pagina=lojas` e `?pagina=encontrar` encaminham para a mesma secção, preservando o texto da morada quando fornecido.

## Histórico: apresentação panorâmica — ronda visual v4

A entrada usa uma composição panorâmica ilustrativa de frescos, com 1942 × 809 px, em toda a largura. A introdução antecede a galeria ampla; a fotografia de pão ocupa a faixa de contactos e os cabeçalhos de catálogo/pesquisa acompanham a campanha. Na secção das nove lojas, mapa e lista têm extremos alinhados; o mesmo princípio foi aplicado aos resultados de proximidade em computador.

A galeria mantém os três tratamentos editoriais a partir das fotografias fornecidas, com indicação explícita do carácter ilustrativo e originais conservados. As imagens têm variantes para ecrãs menores; as três variantes de 1024 px da galeria somam cerca de 747 KB, face aos 3 MB dos PNG de origem.

Prompts, ferramenta nativa e decisões de imagem: [docs/IMAGENS-PANORAMA.md](docs/IMAGENS-PANORAMA.md), [docs/IMAGENS-CAMPANHA.md](docs/IMAGENS-CAMPANHA.md) e [docs/IMAGENS-RETOQUE.md](docs/IMAGENS-RETOQUE.md). Os registos das apresentações anteriores permanecem em [docs/VALIDACAO.md](docs/VALIDACAO.md).

## Histórico: logo e movimento — ronda 5

O cabeçalho, o rodapé e o painel usam agora uma logo com transparência real. Os dois favicons usam o símbolo MH sem fundo; os originais da marca ficam conservados. Ficheiros e prompts da edição nativa ImageGen: [docs/LOGO-TRANSPARENTE.md](docs/LOGO-TRANSPARENTE.md).

As entradas durante o scroll atuam em títulos, textos e cartões, mantendo as secções, os mapas e os formulários visíveis. As fotografias recebem um movimento ligeiro, há entradas em sequência e transições nos controlos. O movimento reduzido cancela os efeitos, incluindo quando a preferência muda. O painel tem transições curtas entre espaços, com os controlos disponíveis desde o primeiro instante.

## Painel

O painel usa uma barra lateral azul escura, acentos laranja, indicadores coloridos, fotografias largas e uma faixa de pão nas áreas de gestão. A visão geral mostra o estado real da rede e a informação por completar. A edição de lojas usa separadores de localização, contactos/serviços e horários, conserva rascunhos e permite copiar horários entre dias úteis. Os campos inválidos são apresentados antes de guardar.

O folheto admite PDF até 30 MB/40 páginas, pré-visualização legível na proporção original, navegação por página, título e validade, com estados claros de preparação e gravação. Permite exportar dados, descarregar o PDF e repor os originais.

A página inicial mostra a primeira página do PDF real, carregada quando se aproxima do ecrã. O visualizador adapta a página ao ecrã inteiro, mantém a página e o zoom e permite sair com Escape antes de fechar o documento.

As alterações às lojas ficam em localStorage e os PDFs em IndexedDB, apenas no mesmo navegador e origem. `localhost` e `127.0.0.1` são origens diferentes. As pesquisas de morada ficam apenas na página. O acesso é autenticado; os conteúdos editados continuam locais e não há publicação remota.

## Conteúdo e apresentação

- `data/lojas.json`: nove lojas e dados de origem.
- `data/config.json`: marca, textos, serviços, mapa e motor de moradas.
- `data/folheto.json`: título, validade e PDF de exemplo.
- `css/styles.css`, `css/home.css`, `js/app.js`: apresentação e percursos do site.
- `js/gallery.js`, `css/gallery.css`: pré-visualização de fotografias e galeria completa.
- `css/viewer-mobile.css`: janela do folheto na página pública móvel, sem alterar o visualizador do painel.
- `js/motion.js`, `css/motion.css`: entradas de conteúdo, parallax e transições de interação.
- `js/devplus-mark.js`, `css/devplus.css`: logótipo DevPlus e rotação do «+» no rodapé.
- `preview_mobile.py`, `mobile-preview.html`: pré-visualização móvel independente, apenas da página pública.
- `server.py`, `login/index.html`, `js/auth.js`, `css/auth.css`: acesso e sessões do painel.
- `js/nearest.js`: sugestões, resolução de moradas e proximidade.
- `js/content-store.js`, `js/panel.js`, `css/panel.css`: gestão local.

## Verificar

```
node tests/validate.mjs
node tests/nearest.mjs
node tests/content-store.mjs
node tests/explorer.mjs
node tests/gallery.mjs
python3 -m unittest discover -s tests -p 'test_*.py'
```

O roteiro, as referências do motor e os dados ainda por confirmar estão em [docs/DEMO.md](docs/DEMO.md). Os resultados das verificações, revisões visuais e capturas estão em [docs/VALIDACAO.md](docs/VALIDACAO.md). Os testes Python incluem a autenticação do painel e o isolamento do serviço de pré-visualização móvel. O registo anterior foi conservado em [docs/HISTORICO-20261006.md](docs/HISTORICO-20261006.md).
