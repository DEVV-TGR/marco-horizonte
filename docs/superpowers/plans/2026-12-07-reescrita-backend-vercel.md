# Reescrita do backend para a Vercel — Plano de implementação

> **Contexto histórico:** a Parte A retrata o estado de 7/12/2026; referências ao backend Python, aos seus comandos e configurações descrevem o sistema anterior, removido na Tarefa 12. Os contratos operacionais atuais estão em [docs/vercel](../../vercel/README.md). As checklists da Tarefa 13 e da passagem a produção continuam por executar.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** pôr o painel, os formulários, a newsletter e o envio de e-mails do Marco Horizonte a funcionar na Vercel (plano Pro da equipa `dev-plus1`), sem servidor sempre ligado e sem disco, com bases de dados novas e exclusivas deste projeto.

**Arquitetura:** o backend Python (servidor HTTP + SQLite + fila em thread) é substituído por **uma função Node.js** na Vercel (`api/index.js`), que recebe todas as rotas dinâmicas por *rewrites*. Os dados passam para um **projeto Neon novo** (Postgres, Frankfurt), com três ramos (`main`, `preview`, `dev`). Os ficheiros vão para **Blob stores novos**: privados para os CV e públicos para o folheto e o conteúdo publicado. As páginas públicas nunca acordam a base de dados: leem um *snapshot* publicado no Blob, com cache na CDN.

**Tecnologia:** Node.js 24 (ESM, JavaScript sem passo de build), `pg` + `@vercel/functions` (`attachDatabasePool`, `waitUntil`), `@vercel/blob`, `nodemailer`. Nos testes: `node:test` + `@electric-sql/pglite` (Postgres em memória, sem rede).

**Spec:** a Parte A deste documento é o desenho e tem de ser lida antes das tarefas. A origem é a conversa de 7/12/2026 e o código atual em `backend/`, `server.py` e `tests/test_*.py`.

## Global Constraints

- Nenhum dado, credencial, base de dados ou Blob store de outro projeto da equipa é lido, escrito ou ligado. **Não tocar** em `neon-lime-lighthouse`, `upstash-kv-purple-anchor` nem `damira-blob`.
- Região única na UE: Neon `aws-eu-central-1` (Frankfurt), funções em `fra1`, Blob stores em Frankfurt sempre que a consola o permita.
- Nenhuma palavra-passe, token ou valor de variável secreta entra no Git, nos PRs, nos logs, em `docs/` ou em conversas. Na documentação escrevem-se **só nomes** de variáveis.
- Os logs nunca incluem e-mails, nomes, telefones, mensagens, IPs, tokens, cookies ou conteúdos de CV.
- As respostas da API mantêm **exatamente** os campos, os textos de erro em português e as unidades atuais. Por exemplo, `created` continua em segundos *epoch*, porque o painel e o site dependem disso.
- Cookie `mh_panel_session`: `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`.
- Palavras-passe: formato `pbkdf2_sha256$<iterações>$<salt_hex>$<hash_hex>`, mínimo de 600 000 iterações, compatível com os hashes já gerados por `python3 server.py --hash-password`.
- Limites a manter: login 5 tentativas/60 s por IP; formulários públicos 10 pedidos/10 min por IP; mensagem até 5000 caracteres; assunto de campanha até 160; corpo até 12000; folheto PDF até 30 MB e 40 páginas.
- Retenção a manter: pedidos e CV 180 dias; histórico de envios 7 dias (exceto em fila ou a enviar); inscrições pendentes apagadas 24 h depois de expirarem; canceladas 90 dias depois do cancelamento; sessões 8 h.
- Os formulários de produção só abrem com `MH_LEGAL_READY=1` **e** o `legal.json` aprovado (hoje em `public/data/`, em `conteudo/base/` depois da Tarefa 5) (`status: "approved"`, `productionApproved: true`). Ver a decisão D9.
- Toda a alteração feita à mão numa consola (Vercel, Neon, GitHub, DNS) fica registada em `docs/vercel/REGISTO.md`, com data, quem fez, o quê e onde.

## Review Focus

1. **Dois envios ao mesmo tempo:** o cron e um `waitUntil` podem tentar enviar a mesma mensagem. Cada mensagem tem de sair **uma só vez**. O teste fica na Tarefa 9 (`dispatch reclama cada mensagem uma única vez`).
2. **Função interrompida a meio de um envio:** uma mensagem em `sending` há mais de 15 minutos passa a `uncertain` e nunca é repetida automaticamente. O teste fica na Tarefa 9 (`sending antigo passa a uncertain`).
3. **Pedidos de outra origem:** um POST *multipart* sem `Origin`, ou com `Origin` de outro domínio, é recusado com 403, incluindo nas previews. O teste fica na Tarefa 1 (`multipart exige Origin permitida`).
4. **Variáveis em falta em produção:** a API responde 503 «Serviço em configuração», nunca usa valores de demonstração e regista só o **nome** da variável em falta. O teste fica na Tarefa 1 (`produção sem MH_HASH_KEY falha fechada`).
5. **Folheto inválido carregado diretamente para o Blob:** o PDF pendente é apagado e o folheto publicado anterior mantém-se intacto. O teste fica na Tarefa 6 (`PDF com /JavaScript é recusado e o pendente é apagado`).

---

# Parte A — Desenho

## A1. Situação atual (7/12/2026)

- A Vercel serve só `public/` como site estático (preset «Other», sem ligação ao Git; deploys feitos pela CLI).
- Todas as rotas `/api/*` dão 404. O login do painel não funciona e os formulários mostram-se indisponíveis.
- `/painel/` abre sem login. Não mostra dados, mas o ecrã fica visível.
- `public/data/legal.json` está em `status: "draft"`.
- Nunca houve dados reais em produção, por isso **não há migração de dados**. Começa-se com bases vazias.

## A2. Decisões

| # | Decisão | Porquê | Estado |
|---|---|---|---|
| D1 | Backend em **Node.js 24**, não Python | O Blob (envio direto do navegador, store privado), o `waitUntil` e o pool de base de dados só têm SDK oficial em Node. O repositório já usa Node nos scripts e nos testes do frontend. | proposto |
| D2 | **Projeto Neon novo** `marco-horizonte` (Frankfurt), com ramos `main` → Production, `preview` → Preview e `dev` → desenvolvimento local | Isolamento total dos outros projetos; os limites do plano Free contam por projeto. A criação automática de um ramo por deploy fica desligada (o Free só permite 10 ramos). | pedido pelo Tomás |
| D3 | **Quatro Blob stores novos:** `mh-privado-producao`, `mh-publico-producao`, `mh-privado-testes`, `mh-publico-testes` | Os CV são dados pessoais e precisam de store privado. O folheto é público e chega a 30 MB, acima do que uma função consegue devolver. Os stores de testes nunca recebem dados de produção. | proposto |
| D4 | As leituras públicas (`/data/lojas.json`, `/data/folheto.json`, o PDF) **nunca consultam o Neon**: leem um *snapshot* gravado no Blob público quando o painel publica, com cache CDN de 60 s | No Neon Free, a base que acorda fica ligada 5 minutos. Com visitas constantes estaria sempre ligada e passaria as 100 h de computação por mês. | proposto |
| D5 | E-mails enviados **logo a seguir ao pedido** (`waitUntil`), mais um **cron de hora a hora** para o que ficar em fila e para as limpezas | Sem processo sempre ligado. O cron de hora a hora gasta cerca de 15 h de computação por mês no Neon. | proposto |
| D6 | **CV passa de 5 MB para 4 MB**, enviado como `multipart/form-data` (sem base64) | A Vercel recusa pedidos acima de 4,5 MB. Muda o texto do formulário e o da privacidade. | **confirmado pelo Tomás (7/12/2026)** |
| D7 | Folheto: **envio direto do navegador para `mh-publico-*`** (*client upload*) com token emitido só a sessões válidas. O servidor valida o PDF depois e, se for inválido, apaga-o | Contorna o limite de 4,5 MB e mantém a validação atual. O `onUploadCompleted` **não é usado**, porque a proteção das previews o bloquearia. | proposto |
| D8 | Contas guardadas na tabela `accounts`. Um script gera o hash e devolve **o SQL para colar na consola Neon** | As credenciais da base de produção nunca saem da Vercel nem do Neon para um portátil. | proposto |
| D9 | Mantém-se o bloqueio legal dos formulários. **Exceção nova:** o «Enviar teste» do painel (só para `MH_TEST_EMAIL`) exige apenas o SMTP configurado | Permite validar o SMTP da Equiregis antes da aprovação legal, sem processar dados de visitantes. | **confirmado pelo Tomás (7/12/2026)** |
| D10 | O modo «local» (dados guardados só no navegador) sai do backend; `contentMode` é sempre `"server"` | Na Vercel há sempre armazenamento partilhado. O código local do frontend fica, sem uso, para uma limpeza posterior. | proposto |
| D11 | Git: a Vercel passa a estar ligada a `DEVV-TGR/marco-horizonte`. Cria-se o ramo de integração `reescrita/vercel` e faz-se **um PR por tarefa** para esse ramo. O PR final `reescrita/vercel → main` é a passagem a produção | Cada PR tem preview própria para verificar. O `main`, e portanto a produção, não muda até ao fim. | proposto |
| D12 | Migrações SQL versionadas em `db/migrations/`, aplicadas **à mão** pela ordem `dev` → `preview` → `main`, **nunca no build** | Um deploy nunca altera a base de produção sozinho. | proposto |
| D13 | O painel (HTML, JS e CSS) sai de `public/` e passa a ser servido pela função, só com sessão válida | Mantém a proteção que o servidor Python já dava e fecha o `/painel/` hoje aberto. | proposto |

## A3. Inventário de todos os dados guardados

| Dado | Hoje (Python) | Na Vercel | Dados pessoais? | Retenção |
|---|---|---|---|---|
| Contas do painel (e-mail, hash, ativa) | ficheiro `MH_ACCOUNTS_FILE` | tabela `accounts` (Neon) | sim (e-mail profissional) | enquanto a pessoa tiver acesso |
| Sessões do painel | memória do processo | tabela `sessions`, só com o **hash SHA-256** do token | sim (e-mail) | 8 h, depois apagadas pelo cron |
| Tentativas de login por IP | memória | tabela `rate_limits`, com o IP em **HMAC** e nunca em claro | pseudonimizado | fim da janela de 60 s |
| Limite dos formulários por IP | memória, com *salt* aleatório | tabela `rate_limits`, HMAC com `MH_HASH_KEY` | pseudonimizado | fim da janela de 10 min |
| Alterações às lojas | SQLite `stores` | tabela `store_overrides` (jsonb) + snapshot `publicado/lojas.json` no Blob público | não | até serem repostas |
| Data da última publicação | SQLite `state` | tabela `content_state` | não | — |
| Folheto (metadados + PDF) | SQLite `flyer` (PDF em BLOB) | tabela `flyer` (metadados + URL) + PDF em `mh-publico-*`, em `folhetos/` | não | até ser substituído (o anterior é apagado) |
| Mensagens de contacto | SQLite `submissions` | tabela `submissions` | **sim** | 180 dias |
| Candidaturas | SQLite `submissions` + CV em BLOB | tabela `submissions` + CV em `mh-privado-*`, em `cv/<id>.pdf` | **sim** (CV) | 180 dias; o CV é apagado com o pedido |
| Subscritores da newsletter | SQLite `subscribers` | tabela `subscribers`, com tokens só em hash | **sim** | pendentes 48 h; cancelados 90 dias |
| Registo do consentimento | coluna `consent` + `version` | as mesmas colunas | **sim** | o mesmo que o subscritor |
| Campanhas | SQLite `campaigns` | tabela `campaigns` | não | sem limite |
| Fila e histórico de e-mails (MIME completo) | SQLite `mail` | tabela `mail` (MIME em `bytea`, apagado depois de enviado) | **sim** | 7 dias, exceto em fila ou a enviar |
| Chave dos links de cancelamento | ficheiro `newsletter.key` | variável `MH_NEWSLETTER_KEY` (Sensitive) | segredo | permanente: **não rodar** sem plano |
| Folhetos pendentes (carregados e ainda não validados) | — | `mh-publico-*`, em `folhetos/pendentes/` | não | apagados pelo cron ao fim de 24 h |
| Dados base (lojas, folheto exemplo, config, legal) | `public/data/*.json` | `conteudo/base/*.json`, incluídos na função | não | no Git |

Tudo o que não está nesta tabela não é guardado.

## A4. Esquema da base de dados (`db/migrations/0001_inicial.sql`)

Todas as datas em `timestamptz`. Nas respostas JSON são convertidas em segundos *epoch* (`created`, `confirmed`, `withdrawn`).

- `schema_migrations(version text PK, applied_at timestamptz NOT NULL DEFAULT now())`
- `accounts(email text PK CHECK (email = lower(email)), password_hash text NOT NULL, active boolean NOT NULL DEFAULT true, created_at, updated_at)`
- `sessions(token_hash text PK, email text NOT NULL REFERENCES accounts ON DELETE CASCADE, account_version text NOT NULL, expires_at timestamptz NOT NULL, created_at)`, com índice em `expires_at`
- `rate_limits(bucket text, key_hash text, count integer NOT NULL, window_ends timestamptz NOT NULL, PRIMARY KEY (bucket, key_hash))`
- `store_overrides(id text PK, value jsonb NOT NULL, updated_at)`
- `content_state(id integer PK CHECK (id = 1), updated_at timestamptz)`, com uma linha inicial `(1, NULL)`
- `flyer(id integer PK CHECK (id = 1), metadata jsonb NOT NULL, blob_url text NOT NULL, blob_pathname text NOT NULL, updated_at)`
- `submissions(id text PK, kind text CHECK (kind IN ('message','career')), name, email, phone, stores jsonb, category, message, cv_pathname text NULL, created_at, status text CHECK (status IN ('new','handled')), privacy_version text)`
- `subscribers(id text PK, email text UNIQUE NOT NULL, status text CHECK (status IN ('pending','active','unsubscribed')), token_hash text NULL, expires_at, unsubscribe_token_hash text NULL, created_at, confirmed_at NULL, withdrawn_at NULL, version text, consent text)`
- `campaigns(id text PK, subject, body, flyer boolean, state text CHECK (state IN ('draft','local','queued','sent','failed')), created_at)`
- `mail(id text PK, recipient, subject, mime bytea NULL, state text CHECK (state IN ('local','queued','sending','sent','failed','uncertain','cancelled')), created_at, sending_since timestamptz NULL, campaign_id text NULL, subscriber_id text NULL, submission_id text NULL, error text NULL)`, com índice em `(state, created_at)`

Os IDs são `randomBytes(16).toString('hex')` (32 caracteres hexadecimais), como hoje.

## A5. Rotas

Todas as rotas passam por `api/index.js`, através dos rewrites do `vercel.json`. Todas as respostas JSON levam `Cache-Control: no-store`, exceto quando a tabela indica outra cache.

| Método e caminho | Acesso | Notas |
|---|---|---|
| `GET /api/saude` | público | `{ok:true}`; não toca na base de dados |
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/session` | público / sessão | o mesmo contrato de hoje; JSON até 4096 bytes |
| `GET /painel/` e os 6 recursos do painel | sessão | sem sessão, o HTML devolve 303 para `/login/?next=%2Fpainel%2F` e o JS/CSS devolve 401 JSON |
| `GET·PUT·DELETE /api/content` · `POST /api/content/import` | sessão | o mesmo contrato; publicar regrava o snapshot |
| `GET /api/flyer` · `PUT /api/flyer` · `DELETE /api/flyer` | sessão | o PUT passa a receber `{flyer, pathname}` em vez de `pdfBase64` |
| `POST /api/flyer/upload-token` | sessão | **novo**; protocolo `handleUpload` do `@vercel/blob/client` |
| `GET /data/config.json` · `/data/legal.json` | público | `s-maxage=300`; o config leva `contentMode:"server"`; o legal leva os dados do operador vindos das variáveis |
| `GET /data/lojas.json` · `/data/folheto.json` | público | lidos do snapshot no Blob; `s-maxage=60, stale-while-revalidate=300` |
| `GET /data/folheto-publicado.pdf` | público | 302 para o URL do Blob público |
| `GET /api/communications/config` | público | `{available, testMode, privacyVersion}` |
| `POST /api/messages` | público | JSON até 64 KB |
| `POST /api/careers` | público | **multipart** até 4,5 MB; CV ≤ 4 MB |
| `POST /api/newsletter/subscribe` · `POST /api/newsletter/action` | público | o mesmo contrato |
| `GET /api/communications` · `/api/communications/cv/:id` · `/api/communications/mail/:id[?preview=1]` | sessão | o CV é lido do Blob privado e enviado por *stream* |
| `POST /api/communications/{campaign,test,send,delete,status,retry}` | sessão | o mesmo contrato |
| `GET /api/cron/hourly` | `Authorization: Bearer $CRON_SECRET` | envia o que ficou em fila e faz as limpezas |

## A6. Variáveis de ambiente

Os valores **nunca** são escritos no repositório. As variáveis marcadas com † são criadas como **Sensitive** na Vercel.

| Variável | Production | Preview | Development (local) |
|---|---|---|---|
| `MH_ENV` | `production` | `preview` | `development` |
| `MH_SITE_URL` | `https://marcohorizonte.pt` | não definir (usa `https://$VERCEL_BRANCH_URL`) | `http://localhost:3000` |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` † | ramo `main` (integração Neon) | ramo `preview` (manual) | ramo `dev` (manual) |
| `MH_BLOB_PRIVADO_READ_WRITE_TOKEN` † | `mh-privado-producao` | `mh-privado-testes` | `mh-privado-testes` |
| `MH_BLOB_PUBLICO_READ_WRITE_TOKEN` † | `mh-publico-producao` | `mh-publico-testes` | `mh-publico-testes` |
| `MH_HASH_KEY` † | 64 hex, exclusivo | 64 hex, exclusivo | 64 hex |
| `MH_NEWSLETTER_KEY` † | 64 hex, exclusivo, **nunca rodar** | 64 hex, exclusivo | 64 hex |
| `CRON_SECRET` † | ≥ 32 caracteres aleatórios | — | — |
| `MH_MAIL_MODE` | `smtp` | `local` (passa a `smtp` só para o teste da Tarefa 13) | `local` |
| `MH_SMTP_HOST` / `MH_SMTP_PORT` / `MH_SMTP_SECURITY` | `servidor.equiregis.eu` / `465` / `ssl` | iguais, quando em teste | — |
| `MH_SMTP_USER` / `MH_SMTP_PASSWORD` † | caixa de suporte (o Tomás escreve a palavra-passe diretamente na Vercel) | iguais, quando em teste | — |
| `MH_MAIL_FROM` | `Marco Horizonte <suporte@marcohorizonte.pt>` | igual | — |
| `MH_SMTP_HOURLY_LIMIT` | o limite indicado pela Equiregis (por omissão `100`) | igual | — |
| `MH_MESSAGES_EMAIL` / `MH_CAREERS_EMAIL` / `MH_TEST_EMAIL` | **a pedir ao cliente** | endereços internos da DevPlus | — |
| `MH_OPERATOR_NAME` / `MH_OPERATOR_ADDRESS` / `MH_PRIVACY_EMAIL` | **a pedir ao cliente** | valores de teste | valores de teste |
| `MH_LEGAL_READY` | `0` até à aprovação legal | `1` | `1` |

**Variáveis que deixam de existir:** `MH_SECURE_COOKIE`, `MH_ACCOUNTS_FILE`, `MH_CONTENT_MODE`, `MH_DATA_DIR`, `MH_ADMIN_USERNAME`, `MH_ADMIN_PASSWORD`, `PORT`. As instruções que vos enviaram referem algumas delas, mas eram para o servidor Python.

## A7. O que **não** muda

As páginas públicas, o login (`public/js/auth.js`) e os URLs de dados lidos pelo site (`/data/*.json`) ficam iguais. Mantêm-se também os textos das mensagens, as validações das lojas e do folheto, o nome do cookie, os estados das mensagens na caixa de saída e a forma como o painel mostra tudo isto. No frontend mudam **só** três coisas:

- o envio do CV (`public/js/forms.js` e o texto «4 MB»);
- o envio do folheto (`content-client.js`, com a biblioteca do Blob incluída no repositório);
- o local dos ficheiros do painel.

---

# Parte B — Infraestrutura (checklist manual, antes do código)

Cada item feito é registado em `docs/vercel/REGISTO.md`. Este ficheiro é criado na Tarefa 1; até lá, as notas ficam no PR da Fase 0.

### Fase 0 — Preparar (≈ meio dia)

- [ ] **0.1** Pedir à Equiregis: (a) limite de envios por hora e por dia da caixa de suporte; (b) se é permitido enviar a partir de servidores da AWS/Vercel; (c) os registos SPF, DKIM e DMARC do `marcohorizonte.pt`.
- [ ] **0.2** Pedir ao cliente: `MH_MESSAGES_EMAIL`, `MH_CAREERS_EMAIL`, `MH_TEST_EMAIL`, o nome e a morada do operador, o e-mail de privacidade e a lista de pessoas que terão conta no painel.
- [ ] **0.3** Neon (Vercel → Storage → Create → Neon): criar o projeto `marco-horizonte`, região **Frankfurt**, plano Free. Ligá-lo **só** ao projeto Vercel `marco-horizonte` e **só ao ambiente Production**, com a criação de ramos por preview **desligada**.
- [ ] **0.4** Na consola Neon desse projeto, criar os ramos `preview` e `dev` a partir de `main`. Copiar as *connection strings* (com e sem pooler) de `preview` para as variáveis **Preview** do projeto Vercel (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, Sensitive). As de `dev` ficam na Vercel no ambiente **Development**.
- [ ] **0.5** Blob: criar `mh-privado-producao` e `mh-privado-testes` com acesso **Private**, e `mh-publico-producao` e `mh-publico-testes` com acesso **Public**, todos em Frankfurt. Ligar cada um ao projeto `marco-horizonte` com o prefixo de variável indicado em A6 e só nos ambientes indicados em A6.
- [ ] **0.6** Gerar `MH_HASH_KEY` e `MH_NEWSLETTER_KEY` (3 pares diferentes) e `CRON_SECRET`, com `openssl rand -hex 32`. Colá-los diretamente na Vercel como Sensitive, sem os guardar noutro lado.
- [ ] **0.7** Ligar o projeto Vercel ao repositório GitHub `DEVV-TGR/marco-horizonte` (Settings → Git), com `main` como ramo de produção. Confirmar que a proteção das previews (Vercel Authentication) está ligada.
- [ ] **0.8** Criar o ramo `reescrita/vercel` a partir de `main` e fazer push.
- [ ] **0.9 (opcional, 15 min, recomendado)** Medida imediata no site em produção: um PR pequeno para `main` com um `vercel.json` que redireciona `/painel/` e `/login/` para `/` até à passagem a produção. Fecha o painel exposto sem esperar pela reescrita.

### Fase 0b — Provas técnicas (*spike*, ≈ 2 h): decidir se avançamos

Num ramo descartável `spike/vercel`, com uma função mínima em Preview. O código **não** entra no `reescrita/vercel`; só os resultados entram no `REGISTO.md`.

- [ ] **S1** `api/index.js` com `export default { fetch }` responde em `/api/saude` em `fra1`.
- [ ] **S2** A função liga-se ao ramo `preview` do Neon com `pg` e executa `SELECT 1`. Registar a latência do primeiro pedido com a base adormecida e do pedido seguinte.
- [ ] **S3** A função abre TLS para `servidor.equiregis.eu:465` e recebe a saudação/EHLO, **sem login e sem enviar**. Se a ligação for bloqueada: **parar**, porque o plano B é outro fornecedor de SMTP.
- [ ] **S4** Confirmar que um *rewrite* para `/data/lojas.json` funciona quando **não** existe o ficheiro estático, e registar o que acontece quando existe (que tem prioridade).
- [ ] **S5** Envio direto do navegador para `mh-publico-testes` com token emitido pela função; `put`/`get` server-side em `mh-privado-testes` com o token de prefixo próprio. Confirmar que o URL privado não abre sem autenticação.
- [ ] **S6** Um pedido de 4,4 MB em multipart chega à função; um de 4,7 MB é recusado pela Vercel com 413.

**Critério:** com S1 a S6 a passar, avança-se. Qualquer falha é anotada com a alternativa escolhida antes de começar a Tarefa 1.

---

# Parte C — Tarefas de código

**Regras para todas as tarefas:**

- Cada tarefa é um ramo `reescrita/tN-<nome>` e um PR para `reescrita/vercel`, com o modelo `.github/pull_request_template.md` (criado na Tarefa 1).
- O PR só é integrado com `npm test` e `npm run check` a passar, a preview verificada e o `REGISTO.md` atualizado se houve alterações em consolas.
- Os testes do servidor ficam em `tests/server/*.test.mjs` e correm com `node --test tests/server/`.

**Estrutura de ficheiros (decidida aqui):**

```
api/index.js                    ponto de entrada da Vercel (só liga deps → handle)
server/app.js                   router: handle(request, deps) → Response
server/config.js                leitura e validação das variáveis
server/http.js                  json(), readJson(), readMultipart(), sameOrigin(), clientKey(), cookies
server/db.js                    createDb(pool) → { query, transaction }
server/blob.js                  createBlobStores(config) → { privado, publico, handleClientUpload }
server/auth.js                  hashes, login, sessões
server/rate-limit.js            hit()
server/painel.js                servir os ficheiros privados do painel
server/content/validate.js      validateStore, validateStores, validateSlots, validateFlyerMetadata, inspectPdf
server/content/repository.js    lojas e folheto na base de dados
server/content/publish.js       snapshot no Blob público + leituras públicas
server/communications/forms.js       mensagens e candidaturas
server/communications/newsletter.js  inscrição, confirmação, cancelamento
server/communications/mail.js        compor, pôr em fila, enviar
server/communications/campaigns.js   rascunhos, teste, envio
server/communications/dashboard.js   painel de comunicações
server/maintenance.js           limpezas do cron
conteudo/base/{lojas,folheto,config,legal}.json   (movidos de public/data/)
privado/painel/index.html, privado/js/*.js, privado/css/*.css   (movidos de public/)
db/migrations/0001_inicial.sql
scripts/db-migrate.mjs, scripts/conta.mjs
tests/server/helpers/{db.mjs,fake-blob.mjs,fake-transport.mjs,request.mjs}
docs/vercel/{README.md,ARQUITETURA.md,DADOS.md,VARIAVEIS.md,OPERACAO.md,SEGURANCA.md,REGISTO.md}
```

**Interface comum (`Deps`)**, usada por todas as tarefas:

```js
/** @typedef {{ config: Config, db: Db, blob: BlobStores, transport: Transport,
 *   now: () => number /* ms */, waitUntil: (p: Promise<unknown>) => void }} Deps */
```

---

### Tarefa 1: Fundação (router, configuração, cabeçalhos, documentação base)

**Ficheiros:**
- Criar: `api/index.js`, `server/app.js`, `server/config.js`, `server/http.js`, `vercel.json`, `.github/pull_request_template.md`, `docs/vercel/README.md`, `docs/vercel/REGISTO.md`, `docs/vercel/VARIAVEIS.md` (A6 em detalhe), `tests/server/helpers/request.mjs`, `tests/server/config.test.mjs`, `tests/server/http.test.mjs`
- Modificar: `package.json` (dependências e `"engines": {"node": "24.x"}`), `scripts/test.mjs` (corre também `node --test tests/server/`), `.env.example` (variáveis de A6, sem valores)

**Interfaces:**
- Produz: `loadConfig(env: Record<string,string|undefined>) → Config`, que lança `ConfigError(nomeDaVariavel)`. `Config = { environment: 'production'|'preview'|'development', siteUrl: string, allowedOrigins: string[], legalReady: boolean, hashKey: Buffer, newsletterKey: Buffer, cronSecret: string|null, mail: { mode: 'local'|'smtp', host, port, security: 'ssl'|'starttls', user, password, from, hourlyLimit: number, messages, careers, test, privacy }, operator: { name, address } }`
- Produz: `handle(request: Request, deps: Deps) → Promise<Response>`, com uma tabela de rotas `[método, padrão, handler]` à qual as tarefas seguintes acrescentam linhas.
- Produz (`server/http.js`): `json(status, payload, {cookie?, retryAfter?}) → Response`, `readJson(request, limitBytes) → object` (lança `HttpError(400|403|413)`), `readMultipart(request, limitBytes) → FormData`, `sameOrigin(request, config, {requireOrigin}) → boolean`, `clientKey(request, config) → string` (HMAC-SHA256 hex de `x-real-ip`), `sessionCookie(token, config)`, `expiredCookie(config)`.

- [ ] **Passo 1: Escrever os testes que falham**

```js
test('produção sem MH_HASH_KEY falha fechada', () => {
  assert.throws(() => loadConfig({ ...prodEnv, MH_HASH_KEY: undefined }), e => e.variable === 'MH_HASH_KEY');
});
test('qualquer /api com config inválida responde 503 sem detalhes', async () => {
  const r = await handle(req('GET', '/api/auth/session'), depsWithConfigError('MH_HASH_KEY'));
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'Serviço em configuração. Tente mais tarde.' });
});
test('preview aceita a origem de VERCEL_BRANCH_URL e VERCEL_URL', () => {
  const c = loadConfig({ ...previewEnv, VERCEL_BRANCH_URL: 'mh-git-x.vercel.app', VERCEL_URL: 'mh-abc.vercel.app' });
  assert.deepEqual(c.allowedOrigins, ['https://mh-git-x.vercel.app', 'https://mh-abc.vercel.app']);
  assert.equal(c.siteUrl, 'https://mh-git-x.vercel.app');
});
test('multipart exige Origin permitida', () => {
  assert.equal(sameOrigin(multipartReq({ origin: null }), config, { requireOrigin: true }), false);
  assert.equal(sameOrigin(multipartReq({ origin: 'https://evil.test' }), config, { requireOrigin: true }), false);
  assert.equal(sameOrigin(multipartReq({ origin: 'https://marcohorizonte.pt' }), config, { requireOrigin: true }), true);
});
test('Sec-Fetch-Site cross-site é sempre recusado', /* 403 num POST JSON com Origin certa */);
test('JSON acima do limite dá 413 e corpo não-JSON dá 403', /* readJson(4096) */);
test('JSON com NaN/Infinity ou que não é objeto dá 400', /* readJson */);
test('rota /api desconhecida dá 404 {"error":"Pedido indisponível."}', /* handle */);
test('GET /api/saude dá {"ok":true} sem tocar na base', /* deps.db que falha se usado */);
```

- [ ] **Passo 2:** `node --test tests/server/` → FAIL (módulos inexistentes).
- [ ] **Passo 3: Implementar** `server/config.js`, `server/http.js` e `server/app.js`. No `api/index.js`, `export default { fetch(request) { return handle(request, deps()) } }`, com as deps criadas uma vez por instância. O `vercel.json` define `"regions": ["fra1"]`; `functions["api/index.js"] = { maxDuration: 300, includeFiles: "{conteudo,privado,db}/**" }`; rewrites `/api/(.*)` → `/api/index`; e, para **todos** os caminhos, os cabeçalhos `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` e `Referrer-Policy: strict-origin-when-cross-origin`, mais `Cache-Control: no-store` em `/login/(.*)`. O cron **ainda não** é adicionado. Em caso de erro, os logs registam só `nome da rota + código`.
- [ ] **Passo 4:** `node --test tests/server/` → PASS; `npm run check` → PASS.
- [ ] **Passo 5: Documentar:** `docs/vercel/README.md` (índice e como verificar um PR), `REGISTO.md` (as entradas da Fase 0 copiadas para aqui), `VARIAVEIS.md` e o modelo de PR com as secções «O que muda», «Dados afetados», «Variáveis novas (só nomes)», «Como verificar», «Riscos e como reverter» e a checklist.
- [ ] **Passo 6: Commit e PR**

```bash
git add api server vercel.json package.json package-lock.json scripts/test.mjs .env.example .github docs/vercel tests/server
git commit -m "feat(vercel): fundação da função única, configuração e cabeçalhos"
```

**Verificação na preview:** `GET /api/saude` → `{"ok":true}`; `GET /api/xpto` → 404 JSON; os cabeçalhos de segurança aparecem em `/`.

---

### Tarefa 2: Base de dados e migrações

**Ficheiros:**
- Criar: `server/db.js`, `db/migrations/0001_inicial.sql` (esquema A4), `scripts/db-migrate.mjs`, `tests/server/helpers/db.mjs`, `tests/server/db.test.mjs`, `docs/vercel/DADOS.md` (A3 + A4)
- Modificar: `api/index.js` (pool `pg` com `DATABASE_URL` + `attachDatabasePool(pool)` de `@vercel/functions`), `package.json` (`"db:migrate": "node scripts/db-migrate.mjs"`)

**Interfaces:**
- Produz: `createDb(pool) → Db`, com `Db = { query(text, params?) → Promise<{rows}>, transaction(fn: (tx: Db) => Promise<T>) → Promise<T> }`.
- Produz (testes): `createTestDb() → Promise<Db>`, com PGlite e todas as migrações aplicadas.
- Produz: `applyMigrations(db, dir) → string[]` (as versões aplicadas nesta execução).

- [ ] **Passo 1: Testes que falham**

```js
test('migrações aplicam-se uma vez e são idempotentes', async () => {
  const db = await createEmptyPglite();
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), ['0001_inicial']);
  assert.deepEqual(await applyMigrations(db, 'db/migrations'), []);
});
test('todas as tabelas de A4 existem', /* information_schema.tables contém as 11 tabelas */);
test('transaction faz rollback quando fn lança', /* insert + throw → count 0 */);
test('CHECK de estados recusa valores fora da lista', /* INSERT mail state='xpto' rejeitado */);
```

- [ ] **Passo 2:** FAIL. **Passo 3:** implementar. O `scripts/db-migrate.mjs` lê `DATABASE_URL_UNPOOLED`, mostra o *host* e o nome da base, **pede que se escreva o host para confirmar** e só então aplica as migrações numa transação. **Passo 4:** PASS.
- [ ] **Passo 5 (manual, registar):** aplicar no ramo `dev` e depois no `preview` (não no `main`). Antes de cada aplicação, criar na consola Neon um ramo de segurança `backup-AAAAMMDD` a partir do ramo de destino.
- [ ] **Passo 6:** commit `feat(db): esquema inicial e migrações` + PR.

---

### Tarefa 3: Autenticação (contas, sessões, limites de tentativas)

**Ficheiros:**
- Criar: `server/auth.js`, `server/rate-limit.js`, `scripts/conta.mjs`, `tests/server/auth.test.mjs` (porta os casos de `tests/test_auth_server.py`)
- Modificar: `server/app.js` (rotas `/api/auth/*`)

**Interfaces:**
- Produz: `passwordRecord(password) → string`, `verifyPassword(record, password) → Promise<boolean>` (PBKDF2 assíncrono, comparação em tempo constante; com conta inexistente calcula na mesma um hash falso), `createSession(db, email, now) → token`, `getSession(db, token, now) → {email, expires}|null` (inválida se a conta estiver inativa ou se `password_hash ≠ account_version`), `endSession(db, token)`, `requireSession(request, deps) → session|Response(401)`.
- Produz: `hit(db, bucket, keyHash, {max, windowSeconds, now}) → retryAfterSeconds` (0 se permitido; atómico com `INSERT … ON CONFLICT … RETURNING`).
- `scripts/conta.mjs adicionar <email>` pede a palavra-passe sem eco (mínimo 12 caracteres, repetida) e **imprime o SQL `INSERT … ON CONFLICT (email) DO UPDATE`**; `desativar <email>` imprime o `UPDATE`. Não liga a base nenhuma.

- [ ] **Passo 1: Testes que falham**

```js
test('hash gerado pelo Python é aceite', async () => {
  // FIXTURE: gerar antes da Tarefa 12 (que apaga o Python) com `python3 server.py --hash-password` (palavra-passe de teste
  // 'teste-compat-123'), colar aqui como constante.
  assert.equal(await verifyPassword(PY_FIXTURE, 'teste-compat-123'), true);
});
test('login certo define cookie seguro de 8 h', async () => {
  const r = await login(json({ email: 'ana@mh.pt', password: SENHA }));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /^mh_panel_session=[\w-]{40,}; Path=\/; Max-Age=28800; .*HttpOnly; SameSite=Lax; Secure/);
  assert.deepEqual(await r.json(), { authenticated: true, redirect: '/painel/' });
});
test('a base guarda só o hash do token', /* sessions.token_hash ≠ token do cookie; sha256(token) = token_hash */);
test('palavra-passe errada → 401 com a mensagem atual', /* "O utilizador ou a palavra-passe não estão corretos." */);
test('6.ª tentativa em 60 s → 429 com Retry-After', /* e o IP não aparece em claro em rate_limits */);
test('login bem-sucedido limpa as tentativas desse IP', /* hit volta a 0 */);
test('conta desativada revoga sessões existentes', /* UPDATE active=false → GET session 401 */);
test('mudança de palavra-passe revoga sessões', /* UPDATE password_hash → 401 */);
test('logout apaga a sessão e expira o cookie', /* Max-Age=0 */);
test('sessão expirada → 401 e cookie expirado', /* now + 8h + 1s */);
test('POST de login cross-origin → 403', /* Origin evil */);
test('next externo é ignorado', /* next: "https://evil.test" → redirect "/painel/" */);
```

- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5 (manual):** criar uma conta de teste no ramo `preview` com `node scripts/conta.mjs adicionar …`, colando o SQL na consola Neon. Registar **só o e-mail** no `REGISTO.md`.
- [ ] **Passo 6:** commit `feat(auth): contas e sessões em Postgres` + PR. **Na preview:** login, logout, login errado e 6 tentativas falhadas.

---

### Tarefa 4: Painel protegido

**Ficheiros:**
- Mover (`git mv`): `public/painel/index.html` → `privado/painel/index.html`; `public/js/{panel,content-client,panel-pdf-preview,panel-communications}.js` → `privado/js/`; `public/css/{panel,panel-communications}.css` → `privado/css/`
- Criar: `server/painel.js`, `tests/server/painel.test.mjs`
- Modificar: `vercel.json` (rewrites `/painel`, `/painel/`, `/js/panel.js`, `/js/content-client.js`, `/js/panel-pdf-preview.js`, `/js/panel-communications.js`, `/css/panel.css` e `/css/panel-communications.css` → `/api/index`), `server/app.js`, `scripts/check.mjs` (se verificar caminhos em `public/`)

**Interfaces:**
- Produz: `servePainel(request, deps) → Response`, com um mapa **fixo** URL → ficheiro (os 7 recursos). Qualquer outro caminho → 404.

- [ ] **Passo 1: Testes:** `sem sessão, /painel/ → 303 para /login/?next=%2Fpainel%2F com cookie expirado`; `sem sessão, /js/panel.js → 401 JSON`; `com sessão → 200, content-type certo e Cache-Control no-store`; `caminho fora do mapa (/painel/../server/app.js) → 404`.
- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** confirmar que nenhum ficheiro do painel ficou em `public/` (`git ls-files public | grep -E 'panel|painel'` vazio).
- [ ] **Passo 6:** commit `feat(painel): servir o painel só com sessão` + PR. **Na preview:** `/painel/` sem login redireciona; depois do login abre.

---

### Tarefa 5: Conteúdo das lojas, dados públicos e snapshot

**Ficheiros:**
- Mover: `public/data/{lojas,folheto,config,legal}.json` → `conteudo/base/`
- Criar: `server/blob.js` (parte `publico`/`privado`: `put`, `get`, `del`, `list`), `server/content/validate.js` (porta de `validate_store`, `validate_stores` e `validate_slots`), `server/content/repository.js`, `server/content/publish.js`, `tests/server/helpers/fake-blob.mjs`, `tests/server/content.test.mjs` (porta `tests/test_shared_content.py`)
- Modificar: `vercel.json` (rewrites `/data/(lojas|folheto|config|legal).json` e `/data/folheto-publicado.pdf` → `/api/index`), `server/app.js`

**Interfaces:**
- Consome: `Db` (T2) e `requireSession` (T3).
- Produz: `validateStore(value, base, serviceIds) → store` (lança `ContentError` com as **mesmas mensagens** do Python).
- Produz: `getContent(db) → {mode:'server', version:1, stores, updatedAt}`, `saveStores(db, payload)`, `resetStores(db, payload)`, `importStores(tx, stores)`.
- Produz: `publishSnapshot(deps) → void`, que regrava `publicado/lojas.json` (base fundida com as alterações) e `publicado/folheto.json` em `mh-publico-*`, com `allowOverwrite: true`, `addRandomSuffix: false` e `cacheControlMaxAge: 60`. Também `readPublic(name, deps) → Response`.
- Regra: **toda** a escrita de conteúdo chama `publishSnapshot` **depois** do commit. Se a escrita no Blob falhar, a resposta é 503 «Não foi possível publicar…» e a base fica gravada; o próximo save volta a publicar.

- [ ] **Passo 1: Testes que falham** (os casos do Python, mais estes):

```js
test('GET /data/lojas.json não consulta a base', /* deps.db que lança se usado → 200 */);
test('sem snapshot, /data/lojas.json devolve a base de conteudo/base', /* ... */);
test('guardar uma loja regrava o snapshot com a alteração', /* fakeBlob.publico.get('publicado/lojas.json') */);
test('/data/lojas.json tem Cache-Control public, s-maxage=60, stale-while-revalidate=300', /* ... */);
test('/data/config.json devolve contentMode "server"', /* ... */);
test('/data/legal.json sobrepõe o operador com MH_OPERATOR_*', /* legalName, registeredAddress, privacyEmail */);
test('fotografia com URL externo é recusada com a mensagem atual', /* "As fotografias devem usar os recursos públicos locais." */);
test('horários sobrepostos (incluindo depois da meia-noite) são recusados', /* validateSlots */);
test('PUT /api/content sem sessão → 401', /* ... */);
```

- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** atualizar `docs/vercel/ARQUITETURA.md` com o fluxo publicar → snapshot → CDN.
- [ ] **Passo 6:** commit `feat(conteudo): lojas em Postgres com snapshot público` + PR. **Na preview:** editar uma loja no painel e ver a alteração no site em ≤ 60 s.

---

### Tarefa 6: Folheto (envio direto para o Blob + validação)

**Ficheiros:**
- Criar: `server/flyer.js` (ou dentro de `server/content/`), `public/assets/vendor/vercel-blob/client.mjs` (build ESM fixo de `@vercel/blob/client`, com versão e licença em `public/assets/vendor/vercel-blob/LICENSE` e `VERSION`), `tests/server/flyer.test.mjs`
- Modificar: `server/content/validate.js` (`validateFlyerMetadata` e `inspectPdf`, porta de `validate_flyer`), `server/blob.js` (`handleClientUpload`), `privado/js/content-client.js` (`saveFlyer` e `importLocal` passam a usar `upload()` do vendor → `PUT /api/flyer {flyer, pathname}`), `server/app.js`

**Interfaces:**
- Produz: `POST /api/flyer/upload-token`, que só emite token com sessão válida e origem permitida, `allowedContentTypes: ['application/pdf']`, `maximumSizeInBytes: 30*1024*1024` e caminho obrigatoriamente `folhetos/pendentes/<32 hex>.pdf`.
- Produz: `saveFlyer(deps, {flyer, pathname}) → {flyer: metadata}`. Lê o pendente, valida com `inspectPdf(bytes)` (assinatura `%PDF-`, `%%EOF` nos últimos 2048 bytes, ausência de `/JavaScript|/JS|/Launch|/EmbeddedFiles|/RichMedia|/OpenAction|/AA`, no máximo 40 `/Type /Page`, no máximo 30 MB) e copia para `folhetos/<timestamp>-<hex>.pdf`. Depois apaga o pendente, grava `flyer`, apaga o PDF anterior e publica o snapshot. A metadata mantém `caminho: "data/folheto-publicado.pdf"`.
- `GET /data/folheto-publicado.pdf` → 302 para o `blob_url` lido do snapshot, com `s-maxage=60`.

- [ ] **Passo 1: Testes que falham**

```js
test('PDF com /JavaScript é recusado e o pendente é apagado', async () => {
  // o folheto publicado anterior continua igual
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'Use um PDF sem scripts, anexos ou ações automáticas.');
  assert.equal(fakeBlob.publico.has(pendente), false);
  assert.deepEqual(await getFlyer(db), anterior);
});
test('pathname fora de folhetos/pendentes/ → 400', /* "../cv/x.pdf", "folhetos/x.pdf" */);
test('upload-token sem sessão → 401', /* ... */);
test('41 páginas → "O folheto admite até 40 páginas."', /* ... */);
test('substituir o folheto apaga o PDF anterior do Blob', /* ... */);
test('DELETE /api/flyer repõe o exemplo e apaga o PDF', /* snapshot volta à base */);
test('/data/folheto-publicado.pdf sem folheto → 404', /* ... */);
```

- [ ] **Passos 2 a 4:** FAIL → implementar → PASS. Testar à mão o `content-client.js` no browser da preview.
- [ ] **Passo 5:** commit `feat(folheto): envio direto para Blob com validação no servidor` + PR. **Na preview:** carregar um PDF de 20 MB, vê-lo no site, substituí-lo e confirmar no Blob que o anterior desapareceu.

---

### Tarefa 7: Formulários públicos (mensagens e candidaturas)

**Ficheiros:**
- Criar: `server/communications/forms.js`, `tests/server/forms.test.mjs` (porta os casos de formulários de `tests/test_communications.py`)
- Modificar: `server/app.js`; `public/js/forms.js` (candidatura enviada como `FormData`, `MAX_CV = 4 * 1024 * 1024`, mensagem «até 4 MB»); `public/trabalhe-connosco/index.html` («PDF · máximo 4 MB»); `conteudo/base/legal.json` e `public/privacidade/index.html` se referirem 5 MB

**Interfaces:**
- Consome: `hit` (T3) com `bucket='forms'`, max 10, janela 600 s; `enqueue` e `dispatchSoon` (T9 — **nesta tarefa usa-se um stub** que só insere em `mail`; a T9 liga o envio).
- Produz: `ready(config, legal) → boolean` (o mesmo critério do Python: SMTP, `MH_LEGAL_READY`, HTTPS, legal aprovado, destinos, operador).
- Produz: `submit(deps, kind, fields, cvBytes?) → {message, reference, testMode}`. O CV vai para `mh-privado-*` em `cv/<id>.pdf` **antes** do `INSERT`; se o `INSERT` falhar, o CV é apagado.

- [ ] **Passo 1: Testes que falham:** os mesmos casos e mensagens do Python (campos obrigatórios, telefone, lojas válidas, categoria, `privacy !== true`, *honeypot* `website`, 11.º pedido → «Demasiados pedidos…»), mais:
  - `CV de 4 MB + 1 byte → «Envie o currículo em PDF, até 4 MB.»`
  - `CV sem %PDF- → recusado e nada é gravado no Blob`
  - `o nome do ficheiro do visitante nunca é usado: cv_pathname = "cv/<id>.pdf"`
  - `produção com legal em draft → «Os formulários estão temporariamente indisponíveis. Contacte a sua loja.»`
  - `/api/communications/config em produção com draft → available:false`
  - `/api/careers sem Origin → 403`
- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** commit `feat(formularios): mensagens e candidaturas na Vercel` + PR. **Ponto para o jurídico:** a redução para 4 MB muda o texto do formulário.

---

### Tarefa 8: Newsletter (inscrição, confirmação, cancelamento)

**Ficheiros:**
- Criar: `server/communications/newsletter.js`, `tests/server/newsletter.test.mjs`
- Modificar: `server/app.js`

**Interfaces:**
- Produz: `subscribe(deps, data)`, `tokenAction(deps, action, token) → message` e `unsubscribeToken(config, subscriberId) → hex` (HMAC-SHA256 com `MH_NEWSLETTER_KEY`).
- As ligações usam `${config.siteUrl}/newsletter/?action=confirm#token=…`, com o token **no fragmento**, para nunca chegar aos logs.

- [ ] **Passo 1: Testes:**
  - os textos atuais de sucesso e erro;
  - `pedido repetido em 15 min não envia novo e-mail`;
  - `confirmação expira em 24 h`;
  - `confirmar cria o e-mail de boas-vindas com ligação de cancelamento`;
  - `cancelar marca unsubscribed e cancela campanhas em fila desse subscritor`;
  - `a base guarda só hashes dos tokens`;
  - `cancelar é permitido mesmo com os formulários indisponíveis`.
- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** commit `feat(newsletter): double opt-in em Postgres` + PR.

---

### Tarefa 9: Fila de e-mails e envio SMTP

**Ficheiros:**
- Criar: `server/communications/mail.js`, `tests/server/helpers/fake-transport.mjs`, `tests/server/mail.test.mjs`
- Modificar: `api/index.js` (transporte `nodemailer` com `secure: security === 'ssl'`, `requireTLS` com `starttls`, *timeout* de 12 s), `server/communications/forms.js` e `newsletter.js` (trocar o stub por `enqueue` + `dispatchSoon`)

**Interfaces:**
- Produz: `enqueue(tx, deps, {recipient, subject, body, campaignId?, subscriberId?, submissionId?}) → id`. Compõe o MIME com o `MailComposer` (From, To, Subject, Date, Message-ID `<id@domínio-do-remetente>`, Reply-To = e-mail do visitante só nas mensagens de contacto, rodapé com a identidade do operador) e grava o estado `local` ou `queued`.
- Produz: `dispatch(deps, {ids?, deadlineMs, max}) → {sent, failed}`. Reclama cada mensagem com `UPDATE mail SET state='sending', sending_since=now() WHERE id = (SELECT id FROM mail WHERE state='queued' … ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`. Respeita `MH_SMTP_HOURLY_LIMIT`, contando os `sent` da última hora. Em sucesso fica `sent` e o MIME passa a `NULL`; em erro fica `failed` com a mensagem genérica atual. Antes de enviar uma campanha, confirma que o subscritor continua `active`.
- Produz: `dispatchSoon(deps, ids)`, que chama `deps.waitUntil(dispatch(...))`.
- Produz: `markUncertain(db, now)`, que passa a `uncertain` toda a mensagem `sending` com `sending_since` há mais de 15 min, com o erro atual «Envio interrompido; confirmar entrega antes de repetir.».
- Produz: `smtpConfigured(config) → boolean` (modo `smtp`, host, from). O envio exige `smtpConfigured`; a abertura ao público continua a exigir `ready` (D9).

- [ ] **Passo 1: Testes que falham**

```js
test('dispatch reclama cada mensagem uma única vez', async () => {
  await Promise.all([dispatch(deps, opts), dispatch(deps, opts)]);
  assert.equal(fakeTransport.sent.length, 3); // 3 em fila → 3 envios, nunca 6
});
test('sending antigo passa a uncertain', /* sending_since = now-16min → uncertain + texto atual */);
test('modo local nunca chama o transporte', /* ... */);
test('falha SMTP → failed com mensagem genérica, sem detalhes do servidor', /* ... */);
test('limite por hora: com MH_SMTP_HOURLY_LIMIT=2 e 2 enviados, a 3.ª fica queued', /* ... */);
test('mensagem de contacto leva Reply-To do visitante; candidatura não', /* ... */);
test('subscritor cancelado entre a fila e o envio → cancelled', /* ... */);
test('nenhum console.log contém o e-mail do destinatário', /* espiar console */);
```

- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** commit `feat(email): fila em Postgres e envio por SMTP` + PR.

---

### Tarefa 10: Painel de comunicações e campanhas

**Ficheiros:**
- Criar: `server/communications/dashboard.js`, `server/communications/campaigns.js`, `tests/server/campaigns.test.mjs`
- Modificar: `server/app.js`

**Interfaces:**
- Produz: `dashboard(deps)`, com **o mesmo JSON de hoje** (`config`, `submissions` com `filename` = `"curriculo.pdf"` quando há CV, `subscribers`, `mail`, `campaigns`, `counts`; limites de 200/200/100/50).
- Produz: `saveCampaign`, `sendCampaign(deps, {id}, {test})` (`test`: exige `smtpConfigured` + `MH_TEST_EMAIL`; real: exige `ready`; põe em fila numa transação, responde `{recipients}` e chama `dispatchSoon` com `deadlineMs = now + 240000`), `deleteSubmission` (apaga o CV no Blob **e** as linhas `mail` ligadas), `setStatus` e `retry` (só `failed` → `queued`).
- `GET /api/communications/cv/:id` envia o CV do Blob privado por *stream*, com `Content-Disposition: attachment; filename="curriculo.pdf"` e `Cache-Control: no-store`. `GET /api/communications/mail/:id` devolve o `.eml` ou, com `?preview=1`, o JSON `{subject, body}`; só para o estado `local`, como hoje.

- [ ] **Passo 1: Testes:**
  - `campanha enviada já não pode ser alterada`;
  - `teste com SMTP configurado e legal em draft é permitido (D9)`;
  - `envio real com legal em draft é recusado`;
  - `sem subscritores ativos → «Ainda não existem subscritores confirmados.»`;
  - `eliminar pedido apaga CV no Blob privado`;
  - `retry só aceita failed`;
  - `CV de outro id ou id mal formado → 404`;
  - `todas estas rotas sem sessão → 401`.
- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** commit `feat(painel): comunicações e campanhas` + PR.

---

### Tarefa 11: Cron de hora a hora e limpezas

**Ficheiros:**
- Criar: `server/maintenance.js`, `tests/server/maintenance.test.mjs`, `docs/vercel/OPERACAO.md`
- Modificar: `vercel.json` (`"crons": [{ "path": "/api/cron/hourly", "schedule": "0 * * * *" }]`), `server/app.js`

**Interfaces:**
- Produz: `runHourly(deps) → {sent, purged}`: `markUncertain` → `dispatch(max 200, deadline +240 s)` → `purge`.
- Produz: `purge(deps, now)`, que apaga:
  - pedidos com mais de 180 dias, com os CV no Blob e as `mail` ligadas;
  - `mail` com mais de 7 dias fora de `queued` e `sending`;
  - subscritores pendentes com `expires_at < now − 24 h` e cancelados com `withdrawn_at < now − 90 dias`, com as `mail` ligadas;
  - sessões expiradas e `rate_limits` com janela terminada;
  - `folhetos/pendentes/*` com mais de 24 h.
- A rota exige `Authorization: Bearer ${CRON_SECRET}`; sem ele responde 401.

- [ ] **Passo 1: Testes:** um teste por regra de retenção, com relógio falso (limite −1 s mantém, +1 s apaga); `cron sem segredo → 401`; `cron não apaga mail em sending`.
- [ ] **Passos 2 a 4:** FAIL → implementar → PASS.
- [ ] **Passo 5:** escrever `OPERACAO.md` com estas secções:
  - criar e desativar contas (T3);
  - aplicar migrações (T2);
  - cópias de segurança: um ramo Neon `backup-AAAAMMDD` antes de cada migração em `main`, e um semanal; manter os 2 mais recentes;
  - repor uma cópia;
  - acompanhar falhas de envio;
  - o que fazer se uma chave for exposta;
  - onde ver os logs.
- [ ] **Passo 6:** commit `feat(manutencao): cron horário e retenção` + PR.

---

### Tarefa 12: Desenvolvimento local, limpeza do Python e documentação final

**Ficheiros:**
- Apagar (`git rm`): `backend/`, `server.py`, `preview_mobile.py`, `tests/test_*.py`, `public/mobile-preview.html`
- Modificar:
  - `package.json`: `"dev": "vercel dev"`, sem `start`;
  - `scripts/dev.mjs`: apagar ou substituir por uma nota;
  - `scripts/test.mjs`: sem Python;
  - `README.md`: arranque local com `vercel link` + `vercel env pull .env.local --environment=development` + `npm run dev`;
  - `docs/BACKEND-SEGURANCA.md`: substituir por `docs/vercel/SEGURANCA.md`, mantendo o que continua verdadeiro;
  - `docs/COMUNICACOES.md` e `docs/PARA-PUBLICAR.md`: atualizar as variáveis e os passos.

- [ ] **Passo 1:** antes de apagar o Python, confirmar que o *fixture* de hash da T3 já está no teste.
- [ ] **Passo 2:** `npm test` → PASS sem Python; `npm run check` → PASS.
- [ ] **Passo 3:** `grep -rn "MH_DATA_DIR\|MH_ACCOUNTS_FILE\|server.py" --include=*.md --include=*.js --include=*.mjs .` → só ocorrências históricas, assinaladas como tal.
- [ ] **Passo 4:** commit `chore: remover o backend Python e atualizar a documentação` + PR.

---

### Tarefa 13: Verificação ponta a ponta na preview do ramo de integração

**Ficheiros:**
- Criar: `scripts/smoke.mjs <url>`, que verifica (sem escrever dados) `/api/saude`, os cabeçalhos de segurança, `/data/*.json` e o redirecionamento do `/painel/`; `docs/vercel/VERIFICACAO.md` (checklist manual com resultados)

- [ ] **Passo 1:** `node scripts/smoke.mjs https://<preview-de-reescrita-vercel>` → tudo OK. (17/17 na preview acumulada da T12 e no servidor local; falta a preview final de `reescrita/vercel`.)
- [ ] **Passo 2: Checklist manual (a preencher por quem verifica):**
  - login, sessão de 8 h, logout;
  - editar uma loja e confirmar no site; repor;
  - carregar, substituir e repor o folheto;
  - enviar uma mensagem, uma candidatura com CV de 3,9 MB e uma de 4,1 MB (recusada);
  - newsletter: inscrever, confirmar pela pré-visualização local, cancelar;
  - campanha: rascunho, teste, envio local;
  - eliminar um pedido e confirmar que o CV desapareceu do Blob;
  - `/painel/` numa janela anónima;
  - telemóvel e computador.

  Estado a 11/12/2026: quase tudo verificado na preview acumulada da T12/T13 e, para os percursos que a preview em modo local não permite (formulários públicos, download do CV, teclado, diálogos, telemóvel), num servidor local com o mesmo código (`npm run e2e:server`). Sete defeitos encontrados e corrigidos. Falta repetir na preview final de `reescrita/vercel` e ler o `Set-Cookie` de um novo login publicado. Detalhe em [VERIFICACAO.md](../../vercel/VERIFICACAO.md).
- [x] **Passo 3: SMTP real (só aqui):** na Preview, mudar `MH_MAIL_MODE=smtp` com as credenciais da caixa de suporte e `MH_TEST_EMAIL` interno; fazer «Enviar teste»; confirmar a receção e os cabeçalhos SPF/DKIM; repor `MH_MAIL_MODE=local`. Registar no `REGISTO.md`. Verificado em 11/12/2026 na Preview da T13: envio único, receção na caixa de entrada e SPF/DKIM/DMARC PASS; modo local reposto e confirmado. Evidência em [VERIFICACAO.md](../../vercel/VERIFICACAO.md).
- [x] **Passo 4:** commit `test: verificação ponta a ponta` + PR. Commit `c92b669`, PR #14 em rascunho; os passos 1 e 2 continuam pendentes de fecho no ramo de integração.

---

# Parte D — Passagem a produção

- [ ] **D.1** Todos os PRs das tarefas 1 a 13 integrados em `reescrita/vercel`, com a checklist da T13 completa e assinada por quem verificou.
- [x] **D.2** Criar o ramo Neon `backup-AAAAMMDD` a partir de `main` (vazio, mas fica o hábito) e aplicar `npm run db:migrate` no `main`, confirmando o host. Feito a 12/12/2026: cópia `backup-20261212-main` e migrações `0001`–`0003` aplicadas no SQL Editor (ver REGISTO.md).
- [x] **D.3** Criar as contas reais no `main` com `scripts/conta.mjs` + consola Neon. Cada pessoa recebe a própria palavra-passe por um canal seguro, nunca por e-mail em claro. Feito a 12/12/2026: 4 contas ativas no `main` (ver REGISTO.md).
- [x] **D.4** Confirmar as variáveis de **Production** (A6), com `MH_LEGAL_READY=0` enquanto o legal não estiver aprovado. Feito a 12/12/2026: 16 variáveis criadas em Production, `MH_LEGAL_READY=0` (ver REGISTO.md).
- [x] **D.5** Abrir o PR `reescrita/vercel → main` com o resumo de tudo, a lista de variáveis e o plano de reversão. Revisão por uma segunda pessoa. Feito a 12/12/2026: PR #16, aprovado pelo Adriano.
- [x] **D.6** Integrar e ver o deploy de produção. Correr `node scripts/smoke.mjs https://marcohorizonte.pt`. Feito a 12/12/2026: `fb7a662`, smoke 17/17.
- [x] **D.7** Em produção: login, editar uma loja de forma reversível e repor, e confirmar que `/painel/` está fechado. Fazer «Enviar teste» de uma campanha para `MH_TEST_EMAIL` (D9). Feito a 13/12/2026: a loja foi editada e reposta, e o e-mail de teste chegou ao Gmail.
- [x] **D.8** Confirmar na consola Vercel → Cron Jobs que o `/api/cron/hourly` correu na hora seguinte, com sucesso. Feito a 13/12/2026, depois da correção do PR #17 (minuto 17 e espera pela base): 200 às 23:17 UTC.
- [x] **D.9** Registar tudo no `REGISTO.md`. Feito a 13/12/2026.

**Reversão:** Vercel → Deployments → o último deploy estático → **Instant Rollback**. Volta ao site atual em segundos. A base de dados e o Blob ficam intactos e não afetam o site estático.

**Abertura dos formulários ao público (mais tarde, depois da aprovação legal):** o `legal.json` passa a `approved` com `productionApproved: true` num PR próprio; `MH_LEGAL_READY=1`; redeploy; testar uma mensagem real de ponta a ponta.

---

# Parte E — Depois do lançamento

- Pedir à Equiregis a mudança da palavra-passe da caixa de suporte, porque circulou por mensagens, e atualizar `MH_SMTP_PASSWORD` na Vercel.
- Configurar SPF, DKIM e DMARC com os dados da Equiregis.
- Acompanhar na Vercel → Usage o consumo do Pro (margem atual ≈ 8 $/mês, partilhada com os outros projetos) e no Neon as horas de computação (limite 100/mês).
- Dar ao jurídico a lista nova de subcontratantes e locais de tratamento: Vercel (funções, Blob, logs) e Neon (Postgres, Frankfurt), mais a mudança do CV para 4 MB. Atualizar o `legal.json` e as políticas.
- Opcional: regra de *rate limit* na Vercel Firewall para `/api/auth/login` e para os formulários, como segunda camada.
- Limpeza posterior: retirar do frontend o código do modo local (D10).

---

## Estimativa

| Bloco | Tempo |
|---|---|
| Fase 0 + provas técnicas | ½ dia |
| Tarefas 1 a 4 | 1 dia |
| Tarefas 5 e 6 | 1 dia |
| Tarefas 7 a 9 | 1 dia |
| Tarefas 10 e 11 | ½ a 1 dia |
| Tarefas 12 e 13 + passagem a produção | ½ a 1 dia |
| **Total** | **4 a 5 dias úteis** |
