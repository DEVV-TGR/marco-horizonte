# Dados

Onde fica cada dado guardado pelo Marco Horizonte na Vercel, e como se aplica o esquema da base de dados. Só nomes de variáveis: nenhum valor secreto entra neste ficheiro.

## Inventário de todos os dados guardados

| Dado | Armazenamento | Dados pessoais? | Retenção |
|---|---|---|---|
| Contas do painel (e-mail, hash, ativa; hash da ligação de recuperação, até 30 minutos) | tabela `accounts` (Neon) | sim (e-mail profissional) | enquanto a pessoa tiver acesso |
| Sessões do painel | tabela `sessions`, só com o **hash SHA-256** do token | sim (e-mail) | 8 h, depois apagadas pelo cron |
| Tentativas de login por IP | tabela `rate_limits`, com o IP em **HMAC** e nunca em claro | pseudonimizado | fim da janela de 60 s |
| Limite dos formulários por IP | tabela `rate_limits`, HMAC com `MH_HASH_KEY` | pseudonimizado | fim da janela de 10 min |
| Alterações às lojas | tabela `store_overrides` (jsonb) + parte `lojas` do snapshot `publicado/conteudo.json` no Blob privado (lido só pela função) | não | até serem repostas |
| Snapshot das publicações | `publications` (calendário dos quatro espaços), `folheto` e `pdf` (compatibilidade com o primeiro espaço) em `publicado/conteudo.json` no Blob privado | não | regravado a cada publicação |
| Data da última publicação | tabela `content_state` | não | — |
| Folheto (metadados + PDF) | tabela `flyer` (metadados + URL) + PDF em `mh-publico-*`, em `folhetos/` | não | até ser substituído (o anterior é apagado) |
| Mensagens de contacto | tabela `submissions` | **sim** | 180 dias |
| Candidaturas | tabela `submissions` + CV em `mh-privado-*`, em `cv/<id>.pdf` | **sim** (CV) | 180 dias; o CV é apagado com o pedido |
| Subscritores da newsletter | tabela `subscribers`, com tokens só em hash | **sim** | pendentes 48 h; cancelados 90 dias |
| Registo do consentimento | `subscribers.consent` e `subscribers.version` | **sim** | o mesmo que o subscritor |
| Campanhas | tabela `campaigns` | não | sem limite |
| Anexos da newsletter | Blob privado em `newsletter/anexos/<id>`; metadados em `campaigns.attachments` e cópia das referências em `mail.attachment_delivery` | podem conter, conforme o ficheiro | enquanto uma campanha ou um envio conservado os referenciar; órfãos apagados pelo cron após uma hora |
| Fila e histórico de e-mails (MIME completo) | tabela `mail` (MIME em `bytea`, apagado depois de enviado) | **sim** | 7 dias, exceto em fila ou a enviar |
| Chave dos links de cancelamento | variável `MH_NEWSLETTER_KEY` (Sensitive) | segredo | permanente: **não rodar** sem plano |
| Folhetos pendentes (carregados e ainda não validados) | `mh-publico-*`, em `folhetos/pendentes/` | não | apagados pelo cron ao fim de 24 h |
| Dados base (lojas, folheto exemplo, config, legal) | `conteudo/base/*.json`, incluídos na função | não | no Git |

Tudo o que não está nesta tabela não é guardado.

## Esquema da base de dados (`db/migrations/`)

Todas as datas em `timestamptz`. Nas respostas JSON são convertidas em segundos *epoch* (`created`, `confirmed`, `withdrawn`).

- `schema_migrations(version text PK, applied_at timestamptz NOT NULL DEFAULT now())`
- `accounts(email text PK CHECK (email = lower(email)), password_hash text NOT NULL, active boolean NOT NULL DEFAULT true, created_at, updated_at, recovery_hash text NULL, recovery_expires_at timestamptz NULL, recovery_account_version text NULL)`, com índice único parcial em `recovery_hash`
- `sessions(token_hash text PK, email text NOT NULL REFERENCES accounts ON DELETE CASCADE, account_version text NOT NULL, expires_at timestamptz NOT NULL, created_at)`, com índice em `expires_at`
- `rate_limits(bucket text, key_hash text, count integer NOT NULL, window_ends timestamptz NOT NULL, PRIMARY KEY (bucket, key_hash))`
- `store_overrides(id text PK, value jsonb NOT NULL, updated_at)`
- `content_state(id integer PK CHECK (id = 1), updated_at timestamptz)`, com uma linha inicial `(1, NULL)`
- `flyer(id integer PK CHECK (id BETWEEN 1 AND 4), metadata jsonb NOT NULL, blob_url text NOT NULL, blob_pathname text NOT NULL, updated_at)`; espaços 1–2 para folhetos e 3–4 para promoções especiais
- `submissions(id text PK, kind text CHECK (kind IN ('message','career')), name, email, phone, stores jsonb, category, message, cv_pathname text NULL, created_at, status text CHECK (status IN ('new','handled')), privacy_version text)`
- `subscribers(id text PK, email text UNIQUE NOT NULL, status text CHECK (status IN ('pending','active','unsubscribed')), token_hash text NULL, expires_at, unsubscribe_token_hash text NULL, created_at, confirmed_at NULL, withdrawn_at NULL, version text, consent text)`
- `campaigns(id text PK, subject, body, flyer boolean, state text CHECK (state IN ('draft','local','queued','sent','failed')), created_at, had_purged_failure boolean NOT NULL DEFAULT false, attachments jsonb NOT NULL DEFAULT '[]')`
- `mail(id text PK, recipient, subject, mime bytea NULL, state text CHECK (state IN ('local','queued','sending','sent','failed','uncertain','cancelled')), created_at, sending_since timestamptz NULL, campaign_id text NULL, subscriber_id text NULL, submission_id text NULL, error text NULL, attachment_delivery jsonb NULL)`, com índice em `(state, created_at)`

Os IDs são `randomBytes(16).toString('hex')` (32 caracteres hexadecimais), como hoje.

**Migração `0002_falhas_campanha` (PR #12):** acrescenta `campaigns.had_purged_failure`, inicialmente `false`, sem alterar dados existentes. Quando a retenção elimina um envio `failed`/`uncertain` de um subscritor, guarda apenas esse indicador na mesma transação. Não conserva destinatário, MIME ou datas do envio, e permite que a campanha continue a mostrar falha depois dos sete dias. Envios de teste não marcam o indicador. Aplicar em `dev` e `preview` antes de validar o código do #12 nesses ambientes, e em `main` na passagem a produção, sempre com cópia anterior e pelo procedimento abaixo. Nunca no build. A coluna pode ficar se o código for revertido; não a apagar num rollback.

**Migração `0003_cursor_limpeza_cv` (PR #12):** acrescenta `submissions.cv_failed_at` (`timestamptz`) e `submissions.cv_retry_size` (`smallint` entre 1 e 100), ambas inicialmente nulas, sem alterar dados existentes. A limpeza preenche-as quando o CV de um pedido esteve numa chamada ao Blob que falhou: quando falhou e em que tamanho de grupo volta a ser tentado. Assim os pedidos que ainda não falharam passam à frente e a subdivisão continua entre execuções. Não guarda dados pessoais; sai com o pedido. Aplicar em `dev` e `preview` antes de validar o código do #12 nesses ambientes, e em `main` na passagem a produção, com cópia anterior e pelo procedimento abaixo. Nunca no build. Pode ficar num rollback.

**Migração `0004_recuperar_palavra_passe` (PR #27):** acrescenta a `accounts` três colunas, todas inicialmente nulas, e um índice único em `recovery_hash` (só nas linhas preenchidas). Não altera dados existentes. Quando alguém pede a recuperação, guarda o SHA-256 da ligação (nunca a ligação em claro), a hora em que expira (30 minutos) e o `password_hash` desse momento, para a ligação deixar de valer se a palavra-passe mudar entretanto. As três voltam a `NULL` quando a palavra-passe muda. Não guarda dados pessoais novos. Aplicar em `dev`, `preview` e `main` **antes** de publicar o código do #27, com cópia anterior e pelo procedimento abaixo. Nunca no build. Pode ficar num rollback.

**Migrações `0005_publicacoes` e `0006_anexos_newsletter` (PR #32):** a primeira alarga os IDs de `flyer` para 1–4, preservando o folheto existente no espaço 1. A segunda acrescenta `campaigns.attachments` (lista vazia nos registos existentes) e `mail.attachment_delivery` (inicialmente nula). Este último campo conserva os metadados dos anexos e as opções de composição de cada envio, independentemente de alterações posteriores ao rascunho. Os bytes ficam uma única vez no Blob privado. Aplicar primeiro em `dev`, verificar, depois em `preview`, sempre com cópia anterior; validar a Preview antes de preparar a passagem a produção. O código novo exige as duas migrações. Não remover as colunas nem voltar a limitar os IDs num rollback sem tratar primeiro os dados criados.

## Aplicar as migrações (à mão)

As migrações em `db/migrations/` **nunca correm no build**: um deploy não altera a base de dados sozinho. Aplicam-se à mão, pela ordem `dev` → `preview` → `main` (produção), uma base de cada vez. Estes passos são feitos pelo Tomás nas consolas; o repositório só fornece o script.

Para cada ramo de destino:

1. Na consola Neon (projeto `marco-horizonte`), criar um ramo de segurança `backup-AAAAMMDD-<origem>` a partir do ramo de destino (por exemplo `backup-20261215-dev`), com dados e esquema e eliminação automática a 14 dias, conforme [Operação](OPERACAO.md#cópias-de-segurança).
2. Obter o URL **direto, sem pooler**, do ramo de destino e exportá-lo só nessa shell: `export DATABASE_URL_UNPOOLED=…` (o valor não se escreve em ficheiros nem em conversas).
3. Correr `npm run db:migrate`. O script mostra o nome da base e o *host* (nunca o utilizador, a palavra-passe ou o URL completo) e pede para escrever o *host* para confirmar; se não coincidir, aborta sem alterar nada.
4. Confirmar que o script lista as versões aplicadas (por exemplo `0001_inicial`). Voltar a correr deve responder «Nada a aplicar».
5. Registar em `REGISTO.md` a data, quem aplicou, o ramo e as versões.
6. Só depois de verificar o ramo `dev`, repetir para `preview` e, por fim, para `main`.
7. Depois do deploy, confirmar uma rota que use mesmo as colunas ou tabelas novas. `/api/saude` **não** serve: responde sem consultar a base de dados.

**Se o script não puder ser usado** (por exemplo, sem o URL direto do ramo): SQL Editor do Neon, com o texto comparado com o ficheiro, uma transação por migração e o respetivo `INSERT` em `schema_migrations` dentro dela. Registar em `REGISTO.md` que foi por esta via.

Cada migração corre numa transação, em conjunto com o seu registo em `schema_migrations`: se falhar, a base fica como estava. Para recuperar de um erro maior, seguir o procedimento de reposição em [Operação](OPERACAO.md#repor-uma-cópia).

A função da Vercel usa apenas `DATABASE_URL` (com *pooler*), obrigatória em todos os ambientes. `DATABASE_URL_UNPOOLED` é só para este script.
