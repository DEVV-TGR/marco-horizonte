# Arquitetura

Como os pedidos chegam ao código e onde fica cada coisa. Só nomes de variáveis: nenhum valor secreto entra neste ficheiro.

## Uma função para todas as rotas dinâmicas

O `vercel.json` serve `public/` como site estático e envia por *rewrite* para `api/index.js` (uma função Node.js 24, em `fra1`):

- `/api/*`;
- o painel (`/painel`, `/painel/`, `/painel/index.html` e os 6 módulos `js/` e `css/` do painel);
- os dados públicos `/data/lojas.json`, `/data/folheto.json`, `/data/config.json`, `/data/legal.json` e `/data/folheto-publicado.pdf`.

Na Vercel os ficheiros estáticos ganham aos *rewrites*. Por isso, `public/` nunca pode ter ficheiros nestes caminhos (`tests/server/vercel-json.test.mjs` verifica-o).

`api/index.js` cria as dependências (`Deps`) uma vez por instância:

| Dependência | O quê | Ficheiro |
|---|---|---|
| `config` | variáveis validadas (falha fechada) | `server/config.js` |
| `db` | Postgres (Neon) com `query` e `transaction` | `server/db.js` |
| `blob` | `{ privado, publico }`; cada store fixa o seu token e o acesso (`private` / `public`) | `server/blob.js` |
| `cdn` | `addTag(tag)` nas respostas públicas com cache; `purgeTag(tag)` quando o painel publica | `@vercel/functions` (`addCacheTag`, `dangerouslyDeleteByTag`) |
| `now`, `waitUntil` | relógio (ms) e trabalho depois da resposta | — |

**`overrides` do zod no `package.json`** (revisão do PR #6): o `@vercel/blob` 2.x traz `@vercel/oidc` 3.x → `@vercel/cli-config` ≤ 0.3.5 → `zod@4.1.11`, com o aviso *high* GHSA-mrhx-c7xc-m3w5 (memória esgotada ao validar coleções enormes). O código afetado só valida os ficheiros de configuração locais da CLI da Vercel (renovação do token OIDC), que não vêm de visitantes, por isso não é alcançável pela aplicação. Mesmo assim, o `overrides` fixa `zod` em `^4.6.7` (a mesma linha 4.x, já usada pelo `@vercel/functions`) e o `npm audit --omit=dev` fica limpo. Retirar o `overrides` quando o `@vercel/blob` passar a usar `@vercel/oidc` ≥ 5.

## Conteúdo das lojas: publicar → snapshot → CDN (Tarefa 5, decisão D4)

As páginas públicas **nunca acordam a base de dados**. No Neon Free a base fica ligada 5 minutos depois de cada consulta, e com visitas constantes passaria das 100 h de computação por mês.

```
painel ── PUT/DELETE /api/content, POST /api/content/import
            │ 1. sessão válida (senão 401) → 2. JSON com origem permitida (senão 403)
            │ 3. validação (senão 400, nada é gravado)
            ▼
          Postgres: store_overrides + content_state (uma transação)      ── falha → 503 «Não foi possível guardar…»
            │ 4. depois do commit
            ▼
          publishSnapshot: lê a base e regrava UM ficheiro no Blob privado ── falha → 503 «Não foi possível publicar…»
            └─ publicado/conteudo.json  { lojas,   base de conteudo/base com as alterações por cima   (os dados ficam gravados,
                                          folheto, folheto da base com os metadados publicados     o site continua com a
                                          pdf }    { url } do PDF publicado, ou { url: null }        publicação anterior
                                                                                                     inteira; a gravação
                                                                                                     seguinte volta a publicar)
            │ 5. apaga a cache da CDN pela etiqueta mh-conteudo-<ambiente>  ── falha → só regista; a cache expira em 60 s
            ▼
site ── GET /data/lojas.json ──► CDN da Vercel (s-maxage=60, stale-while-revalidate=300, etiqueta mh-conteudo-<ambiente>)
                                   │ só quando não tem cópia
                                   ▼
                                 função → Blob privado (publicado/conteudo.json, lido sem cache: ?cache=0) → parte `lojas`
                                          sem snapshot → conteudo/base/lojas.json
                                          Blob em baixo → 503 sem cache
```

- **Um só ficheiro de snapshot**: `put` de `publicado/conteudo.json` com `allowOverwrite: true`, `addRandomSuffix: false` e `cacheControlMaxAge: 60`, no Blob **privado** (`mh-privado-*`). Só a função o lê, e o site recebe cada parte por `/data/lojas.json`, `/data/folheto.json` e `/data/folheto-publicado.pdf`.
- **Porque um só ficheiro** (revisão do PR #6): a transação do Postgres não desfaz escritas no Blob. Com três ficheiros, uma falha na 2.ª ou 3.ª escrita deixava o site com uma mistura de versões, por exemplo os metadados novos do folheto com o PDF antigo. Um `put` no mesmo caminho troca o ficheiro inteiro: o site vê a publicação nova completa ou a anterior completa. Teste: `publicar é uma só escrita no Blob…` em `tests/server/content.test.mjs`.
- **Porque no store privado, se o conteúdo é público**: o `@vercel/blob` só respeita `useCache: false` em stores privados, onde acrescenta `?cache=0` e lê da origem. Num store público, um ficheiro regravado no mesmo caminho continua a ser servido **antigo** pela cache do Blob até 60 s depois. Foi o que se viu na preview do PR #6: o painel guardava e continuava a mostrar o nome antigo. `tests/server/blob.test.mjs` fixa este comportamento do SDK. O PDF do folheto (Tarefa 6) continua no store público, porque o site o abre pelo URL público.
- **Releitura do painel depois de guardar**: o painel pede `/data/lojas.json?v=<updatedAt>`. Para a CDN é um endereço novo, por isso nunca devolve a cópia anterior, mesmo na fração de segundo em que a limpeza da cache ainda não chegou.
- **Publicações ao mesmo tempo**: o `publishSnapshot` corre dentro de uma transação com `pg_advisory_xact_lock`. Cada publicação lê o estado **depois** do seu próprio commit e grava-o antes de a seguinte ler. Assim, a última a gravar tem sempre o estado mais recente, mesmo com duas pessoas a gravar ao mesmo tempo.
- **Porque se apaga a cache**: depois de gravar, o painel volta a ler `/data/lojas.json`. Sem a purga, mostraria o valor antigo durante até 60 s. A etiqueta inclui o ambiente (`mh-conteudo-production`, `mh-conteudo-preview`), por isso uma preview nunca apaga a cache da produção.
- **Ordem dos campos**: o `jsonb` não guarda a ordem das chaves. O repositório devolve cada loja pela ordem da base, para o JSON publicado ter a mesma forma que `conteudo/base/lojas.json`.
- **`/data/config.json` e `/data/legal.json`** vêm de `conteudo/base/`, com `Cache-Control: public, s-maxage=300`. O `config` leva `contentMode: "server"`. O `legal` substitui `operator.legalName`, `operator.registeredAddress` e `operator.privacyEmail` por `MH_OPERATOR_NAME`, `MH_OPERATOR_ADDRESS` e `MH_PRIVACY_EMAIL`, quando estão definidas.
- **`/data/folheto-publicado.pdf`**: 302 para o URL público do PDF (só para `*.public.blob.vercel-storage.com`), ou 404 sem folheto. A gravação do PDF é da Tarefa 6.

### Rotas do painel (todas exigem sessão)

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/content` | — | `{ mode: "server", version: 1, stores, updatedAt }` (`stores` ordenadas pelo id; `updatedAt` ISO 8601 em UTC ou `null`) |
| `PUT /api/content` | `{ store }` (uma loja) ou `{ stores }` (substitui todas as alterações); até 256 KB | o mesmo que o GET |
| `DELETE /api/content` | `{ id }` ou `{ all: true }`; até 256 KB | o mesmo que o GET |
| `POST /api/content/import` | `{ stores, flyer: null }`; até 1 MiB | `{ content, flyer }`; o folheto na importação chega com a Tarefa 6 |
| `GET /api/flyer` | — | `{ flyer }` (metadados ou `null`) |

## Ficheiros

- `server/content/base.js`: lê `conteudo/base/{lojas,folheto,config,legal}.json` uma vez por instância. Estes ficheiros entram na função pelo `includeFiles` do `vercel.json`.
- `server/content/validate.js`: `validateStore`, `validateStores` e `validateSlots`, com as mesmas mensagens do Python.
- `server/content/repository.js`: lojas e folheto na base de dados.
- `server/content/publish.js`: `publishSnapshot` e as leituras públicas (`readPublic`).
- `server/content/routes.js`: as rotas acima.
