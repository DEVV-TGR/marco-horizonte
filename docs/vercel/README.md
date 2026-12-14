# Marco Horizonte na Vercel

Documentação do backend Node.js 24 na Vercel. A remoção do backend anterior está na Tarefa 12; a verificação ponta a ponta e a passagem a produção têm etapas próprias. Os valores secretos nunca entram nestes ficheiros: só nomes de variáveis.

## Índice

- [ARQUITETURA.md](ARQUITETURA.md): a função única, as dependências e o fluxo publicar → snapshot → CDN do conteúdo das lojas.
- [SEGURANCA.md](SEGURANCA.md): acesso, pedidos, ficheiros, logs e limites das salvaguardas.
- [VARIAVEIS.md](VARIAVEIS.md): todas as variáveis de ambiente, por ambiente.
- [DADOS.md](DADOS.md): inventário dos dados guardados, esquema da base de dados e como aplicar as migrações.
- [OPERACAO.md](OPERACAO.md): o cron de hora a hora e a retenção, contas, migrações, cópias de segurança, falhas de envio, chaves expostas e logs.
- [REGISTO.md](REGISTO.md): registo das alterações feitas à mão nas consolas.
- [VERIFICACAO.md](VERIFICACAO.md): resultados da Tarefa 13, limites da evidência e bloqueios antes de produção.


## Estrutura do código

- `api/index.js`: ponto de entrada da Vercel; cria as dependências uma vez por instância.
- `server/app.js`: router (tabela `[método, padrão, handler]`) e respostas de erro.
- `server/config.js`: leitura e validação das variáveis; falha fechada com `ConfigError` (só o nome da variável).
- `server/http.js`: JSON, leitura limitada do corpo, verificação de origem, cookie de sessão.
- `server/db.js`: `createDb(pool)` (`query`, `transaction`) e `applyMigrations`.
- `server/blob.js`: `createBlobStores(config)` → `{ privado, publico }` (`put`, `get`, `del`, `list`).
- `server/content/`: lojas, dados públicos e snapshot (ver ARQUITETURA.md).
- `server/maintenance.js`: o cron de hora a hora (`GET /api/cron/hourly`) e as limpezas de retenção (ver OPERACAO.md).
- `conteudo/base/`: dados base das lojas, do folheto, da configuração e do legal (no Git, incluídos na função).
- `db/migrations/`: esquema SQL versionado; `npm run db:migrate` aplica-o à mão (ver DADOS.md).
- `vercel.json`: região `fra1`, cron de hora a hora (`/api/cron/hourly`, só em produção), rewrite de `/api/*`, rewrites do painel (`/painel`, `/painel/`, `/painel/index.html` e os 6 módulos `js/` e `css/` do painel) e dos dados públicos (`/data/lojas.json`, `/data/folheto.json`, `/data/config.json`, `/data/legal.json`, `/data/folheto-publicado.pdf`) para a função, cabeçalhos de segurança. O painel vive em `privado/` e só a função o lê e o serve, e apenas com sessão (sem sessão: 303 para o login nas páginas, 401 nos módulos). Como na Vercel os ficheiros estáticos ganham aos rewrites, `public/` nunca pode ter ficheiros nesses caminhos (o teste `tests/server/vercel-json.test.mjs` verifica-o). `outputDirectory` é `public`, por isso `server/`, `privado/`, `conteudo/` e `db/` nunca são servidos como ficheiros estáticos.

## Como verificar um PR

1. `npm test` e `npm run check` a passar.
2. Abrir a preview do PR e confirmar:
   - `GET /api/saude` responde `{"ok":true}`;
   - `GET /api/xpto` responde 404 com `{"error":"Pedido indisponível."}`;
   - os cabeçalhos `X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy`, `Referrer-Policy`, `Permissions-Policy` e `Strict-Transport-Security` aparecem em `/` (ver [SEGURANCA.md](SEGURANCA.md)).
3. Se a API responde 503 «Serviço em configuração», falta ou está inválida uma variável: o nome aparece nos logs da função (nunca o valor).
4. Se houve alterações em consolas, acrescentá-las a `REGISTO.md`.

Os testes do servidor ficam em `tests/server/*.test.mjs` e correm com `node --test 'tests/server/*.test.mjs'` (o `npm test` já os inclui).
