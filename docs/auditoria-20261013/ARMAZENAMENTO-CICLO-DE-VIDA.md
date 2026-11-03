# Armazenamento, PDFs e ciclo de vida — 13 de outubro de 2026

## Diagnóstico anterior às alterações

Os testes existentes `content-store.mjs`, `nearest.mjs` e `gallery.mjs` passaram antes da intervenção. A leitura identificou problemas que esses testes não cobriam:

- A leitura de lojas inválidas ou de uma versão desconhecida devolvia uma coleção vazia ou filtrada. Guardar outra loja podia substituir o envelope original e eliminar entradas que não tinham sido compreendidas.
- A leitura pública do folheto podia criar uma base IndexedDB vazia na primeira visita.
- A pesquisa cancelava pedidos antigos, mas não dispunha de cleanup dos listeners no documento nem dos callbacks de geolocalização após navegação.
- O visualizador não detetava a substituição da página e o primeiro `getPage()` podia continuar depois do fecho. Rasters substituídos mantinham os seus URLs Blob até fechar o documento.
- A validação e as capas de PDF do painel partilhavam o ficheiro de interface e não libertavam sempre os pedidos de carregamento que falhassem antes de produzir um documento.

O backup e as referências visuais anteriores foram preparados antes das alterações, na mesma pasta desta auditoria. Esta fase não alterou os ficheiros CSS/HTML do painel.

## Organização e contratos preservados

- `js/content-store.js`: validação e diagnóstico da sobreposição local. Conserva `marco-horizonte-content-v1`, versão 1, formato dos dados e funções públicas. As escritas conservam entradas e metadados desconhecidos de um envelope válido; um envelope ilegível bloqueia a escrita até recuperação ou reposição explícita. O painel permite descarregar o texto original.
- `js/flyer-store.js`: conserva a BD `marco-horizonte`, versão 1, object store `content` e chave `flyer`. Uma leitura não cria armazenamento novo. Metadados inválidos rejeitam a leitura sem apagar o PDF; `readStoredFlyer()` permite recuperação. Falhas de quota não substituem o folheto anterior.
- `js/content-client.js`: escolhe o armazenamento local ou o modo partilhado opcional fornecido pela sessão. Cada operação partilhada passa pelas APIs autenticadas. Uma sessão expirada nunca causa fallback para gravação no navegador.
- `js/pdf-service.js`: carregamento único e lazy de PDF.js/worker e PageFlip locais, validação e destruição dos recursos. Os caminhos são relativos a `import.meta.url`, incluindo a pré-visualização em `/site/`.
- `js/panel-pdf-preview.js`: renderização das capas, cancelamento, limite de pixels e cache com limite de páginas. Os templates e os controlos aprovados do painel permanecem em `js/panel.js`.
- `js/gallery.js`: `initGallery()` devolve cleanup para os diferentes layouts e `cleanupGallery()` encerra a instância ativa. Cada diálogo tem listeners próprios, libertados ao fechar; a navegação repõe o scroll da página.
- `js/viewer.js`: mantém `openViewer()` e acrescenta `closeViewer()`. Fecho/navegação cancelam renderizações, observers e listeners, destroem PDFs e revogam os URLs Blob. Uma página PDF substituída liberta o raster anterior.
- `js/nearest.js`: `initLocation()` mantém argumentos/callback e devolve cleanup. A ativação Esri exige uma ação explícita, informa sobre texto/IP e pode ser desativada sem guardar a escolha. Pedidos antigos, geolocalização atrasada e callbacks após remoção são ignorados. A geolocalização não é enviada ao geocoder e não é pedida no arranque.

## Modo partilhado e migração

A demonstração continua local por omissão. Com `MH_CONTENT_MODE=server`, o painel usa as APIs do servidor e os dados públicos partilhados. «Dados e definições» disponibiliza «Rever importação»: mostra os nomes das lojas locais editadas e o título/tamanho do PDF antes da confirmação «Importar para o servidor». A importação substitui o snapshot do servidor atomicamente, preservando a cópia original no navegador. Dados locais ilegíveis ou parcialmente inválidos impedem a importação até recuperação; não são silenciosamente descartados.

A reposição de todos os dados no modo servidor usa a mesma transação atómica com lojas vazias e sem folheto. Uma importação ou uma gravação no modo servidor é uma alteração efetiva do conteúdo disponibilizado por esse servidor; o modo foi preparado para configuração explícita do operador, sem publicação remota nesta tarefa.

## Validação automatizada

Executar todas as verificações JavaScript:

```sh
for test in tests/*.mjs; do node "$test" || exit; done
```

Foram acrescentados:

- `tests/content-store.mjs`: versões desconhecidas, bytes recuperáveis, entradas inválidas preservadas ao editar outra loja, indisponibilidade e quota sem perda do snapshot anterior.
- `tests/flyer-store.mjs`: leitura sem criar BD, persistência em nova instância, Blob conservado, quota, metadados inválidos recuperáveis, bloqueio e fecho dos recursos.
- `tests/content-client.mjs`: demo sem APIs, modo partilhado, importação sem mutação prévia, PDF em base64, conservação da origem, reposição atómica e expiração sem fallback local.
- `tests/location-lifecycle.mjs`: ativação explícita, pedidos antigos/abortados, credenciais/referrer externos omitidos, geolocalização independente, callbacks tardios e remoção de listeners/timers.
- `tests/gallery-dialog.mjs`: galeria vazia, uma fotografia e 25 fotografias; grelha integral, ampliação, teclado, wrap, foco, handlers do diálogo e navegação com diálogo aberto.
- `tests/pdf-lifecycle.mjs`: fecho ou navegação durante o carregamento da biblioteca/documento/primeira página; destruição de documentos tardios, cleanup idempotente, URLs Blob e timers.
- `tests/motion.mjs`: movimento reduzido inicial/dinâmico, conteúdo completo, exclusão de formulários/diálogos, pausa quando oculto, scroll instantâneo, BFCache e cleanup.

Todas as verificações JavaScript existentes e acrescentadas passaram na execução desta fase. Os testes usam fixtures pequenas das APIs do navegador, sem introduzir uma framework ou dependências de teste novas. Complementam, mas não substituem, a verificação visual real e a validação das APIs Python.

## Limites a verificar antes de produção

Os dados de demonstração continuam a conter elementos por confirmar pelo operador. A importação não decide se os contactos e horários estão corretos. As escolhas de alojamento, contas individuais, responsáveis, prazos de conservação e fornecedores continuam sujeitas às confirmações empresariais registadas na auditoria principal. Os dados de localização permanecem temporários na página, mas a ativação de um mapa externo implica pedidos de tiles ao respetivo fornecedor; o inventário de privacidade deve manter essa distinção.
