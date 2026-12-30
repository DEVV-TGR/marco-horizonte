# Arquitetura

Como os pedidos chegam ao código e onde fica cada coisa. Só nomes de variáveis: nenhum valor secreto entra neste ficheiro.

**Compatibilidade histórica:** as comparações com o Python neste guia identificam contratos e mensagens preservados do backend removido; não são instruções para executar esse backend. A implementação atual está em `server/`, com o [guia de segurança](SEGURANCA.md).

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
- **`/data/config.json` e `/data/legal.json`** vêm de `conteudo/base/`, com `Cache-Control: public, s-maxage=300`. O `config` leva `contentMode: "server"`. O `legal` substitui `operator.legalName`, `operator.registeredAddress` e `operator.privacyEmail` por `MH_OPERATOR_NAME`, `MH_OPERATOR_ADDRESS` e `MH_PRIVACY_EMAIL`, quando estão definidas. O `legal` público leva só `version`, `informationVersion` e `operator`: contratos, decisões e campos pendentes da revisão legal não saem do servidor.
- **Reserva estática** (revisão final, I7): se `/data/config.json`, `/data/lojas.json` ou `/data/folheto.json` falharem (por exemplo, 503 do Blob), a página inicial lê a cópia em `public/data/reserva/` (igual a `conteudo/base/`; o teste `tests/server/reserva.test.mjs` garante que não diverge) e mostra um aviso de que os horários podem estar desatualizados. Se a reserva também falhar, mostra uma frase para o visitante, sem termos técnicos.
- **`/data/folheto-publicado.pdf`**: 302 para o URL público do PDF (só para `*.public.blob.vercel-storage.com`), ou 404 sem folheto. O PDF é gravado como se descreve na secção seguinte.

## Folheto: envio direto para o Blob → validação → publicação (Tarefa 6, decisão D7)

Uma função na Vercel só aceita pedidos até 4,5 MB, e o folheto pode ter até 30 MB. Por isso o PDF **não passa pela função**: o browser envia-o diretamente para o Blob público, e a função só o valida e publica.

```
painel ── 1. POST /api/flyer/upload-token  { type: "blob.generate-client-token", payload: { pathname } }
            │ sessão (401) + origem (403) + pathname = folhetos/pendentes/<32 hex>.pdf (400)
            ▼
          token de cliente para ESSE caminho: só application/pdf, até 30 MB, válido 15 min, sem sobrescrever
            │ (o token de leitura e escrita do store nunca sai da função)
painel ── 2. put() do @vercel/blob/client (cópia fixa em public/assets/vendor/vercel-blob/) → Blob público
painel ── 3. PUT /api/flyer  { flyer: { titulo, inicio, fim, nomeFicheiro, paginas }, pathname }   (até 16 KB)
            │ a. metadados validados com as mensagens do Python
            │ b. lê o pendente e inspeciona-o: %PDF- no início, %%EOF nos últimos 2048 bytes, sem /JavaScript,
            │    /JS, /Launch, /EmbeddedFiles, /RichMedia, /OpenAction nem /AA, até 40 páginas, até 30 MB
            │ c. copia-o (no próprio Blob) para folhetos/<instante>-<16 hex>.pdf
            │ d. apaga SEMPRE o pendente (válido ou recusado)                         ── recusado → 400, nada muda
            ▼
          Postgres: tabela flyer + content_state (uma transação)                  ── falha → apaga a cópia; 503
            ▼
          publishSnapshot (como nas lojas)                                         ── falha → 503; o PDF anterior fica
            ▼
          apaga o PDF anterior, só se a cache da CDN foi apagada                   ── senão fica órfão (cron, Tarefa 11)
```

- **Regra**: o site nunca fica a apontar para um PDF apagado. O anterior só sai do Blob depois de o snapshot novo estar publicado **e** a cache da CDN apagada; se alguma das duas falhar, fica lá e a limpeza do cron (Tarefa 11) apaga-o.
- **Sem `onUploadCompleted`**: a Vercel avisaria a função quando o envio acabasse, mas a proteção das previews bloqueia esse aviso. Não é preciso: o painel chama o `PUT /api/flyer` a seguir, e é aí que o servidor valida.
- **Pendentes abandonados** (o painel fechou a meio): ficam em `folhetos/pendentes/` até o cron os apagar (24 h, Tarefa 11).
- **`DELETE /api/flyer`**: apaga a linha do folheto, publica (o site volta ao folheto de exemplo da base) e apaga o PDF, com a mesma regra.
- **Importação** (`POST /api/content/import`): com folheto, o painel envia primeiro o PDF da mesma forma e manda `{ stores, flyer, pathname }`. Lojas e folheto são gravados na mesma transação; um PDF recusado não altera nada. Com `flyer: null`, o folheto publicado é removido, como no Python.
- **Cliente no browser**: o painel pede o token com o seu próprio `fetch` (uma sessão expirada dá 401 e volta ao login, como nas outras gravações) e envia com `put()`. A cópia fixa tem só essa função; para a gerar de novo depois de atualizar o `@vercel/blob`: `node scripts/vendor-blob-client.mjs`.

### Rotas do painel (todas exigem sessão)

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/content` | — | `{ mode: "server", version: 1, stores, updatedAt }` (`stores` ordenadas pelo id; `updatedAt` ISO 8601 em UTC ou `null`) |
| `PUT /api/content` | `{ store }` (uma loja) ou `{ stores }` (substitui todas as alterações); até 256 KB | o mesmo que o GET |
| `DELETE /api/content` | `{ id }` ou `{ all: true }`; até 256 KB | o mesmo que o GET |
| `POST /api/content/import` | `{ stores, flyer: null }` ou `{ stores, flyer, pathname }`; até 1 MiB | `{ content, flyer }` |
| `GET /api/flyer` | — | `{ flyer }` (metadados ou `null`) |
| `POST /api/flyer/upload-token` | `{ type: "blob.generate-client-token", payload: { pathname } }`; até 4 KB | `{ type, clientToken }` |
| `PUT /api/flyer` | `{ flyer, pathname }`; até 16 KB | `{ flyer }` (metadados gravados, com `tamanho`, `caminho: "data/folheto-publicado.pdf"`, `exemplo: false` e `updatedAt`) |
| `DELETE /api/flyer` | `{}` | `{ flyer: null }` |

## Formulários públicos: mensagens e candidaturas (Tarefa 7, decisões D6 e D9)

**Resultado incerto de COMMIT:** `createDb` distingue um erro da operação de um erro ao receber a confirmação do COMMIT (`CommitUncertainError`). Neste último caso, CV e cópia nova do folheto não são apagados, porque a transação pode já estar gravada. A resposta é 503, sem repetição automática nem garantia de rollback. O cron existente reconcilia os ficheiros com as referências da base e do snapshot, respeitando a margem de uma hora; se não conseguir ler essas referências, não apaga. Aplica-se também à importação com folheto. As compensações imediatas descritas abaixo e no fluxo do folheto aplicam-se apenas às falhas anteriores ao COMMIT. Regressões em `tests/postgres/commit-files.test.mjs`: COMMIT real com reconhecimento perdido e resultado não gravado, CV, PUT/importação, limpeza e republicação.

```
site ── POST /api/messages  JSON até 64 KB (Origin, se vier, tem de ser a do site)
site ── POST /api/careers   multipart até 4 500 000 bytes, Origin obrigatória; CV em PDF até 4 MB (decisão D6)
          │ 1. corpo: 403 (tipo ou origem), 413 (tamanho), 400 (inválido)
          │ 2. guard: disponível? (só em produção, ver abaixo) → honeypot `website` → 10 pedidos/10 min por IP
          │    (o IP só entra como HMAC com MH_HASH_KEY, na tabela rate_limits)
          │ 3. validação: as mesmas regras e mensagens do Python                     ── 400, nada é gravado
          │    (no CV, também o fim do ficheiro: %%EOF nos últimos 2048 bytes, como no folheto)
          ▼
        candidatura: CV → Blob PRIVADO em cv/<id>.pdf (nunca o nome do ficheiro do visitante)  ── falha → 503
          ▼
        Postgres: submissions + mail (uma transação)                ── falha → apaga o CV; 503, nada fica gravado
          ▼
        { message, reference, testMode }
```

- **Disponibilidade** (`ready`, decisão D9): fora de produção, sempre. Em produção exige `MH_MAIL_MODE=smtp`, `MH_LEGAL_READY=1`, site em HTTPS, `conteudo/base/legal.json` com `status: "approved"` e `productionApproved: true`, `MH_MESSAGES_EMAIL`, `MH_CAREERS_EMAIL` e `MH_PRIVACY_EMAIL` válidos, `MH_OPERATOR_NAME`, `MH_OPERATOR_ADDRESS`, `MH_SMTP_HOST` e `MH_MAIL_FROM`. Sem isto, os dois formulários respondem «Os formulários estão temporariamente indisponíveis. Contacte a sua loja.».
- **`GET /api/communications/config`** → `{ available, testMode, privacyVersion }`. O site só ativa o botão de envio com `available` e **sem** `testMode`: com `MH_MAIL_MODE=local` (previews), os formulários aparecem desativados, como no Python.
- **E-mail para a equipa**: a mensagem leva os dados do pedido e `Reply-To` com o e-mail do visitante; a candidatura só avisa e dá a referência (os dados e o CV ficam no painel). O MIME é composto ao pôr em fila (Tarefa 8) e sai logo a seguir ao pedido (Tarefa 9).
- **Mudanças de linha**: o browser envia as caixas de texto do multipart com CRLF; voltam a LF, como na versão JSON.

## Newsletter: dupla confirmação (Tarefa 8)

```
site ── POST /api/newsletter/subscribe { email, consent: true }   JSON até 64 KB; guard como os formulários
          │ uma só instrução (INSERT … ON CONFLICT … WHERE): novo pedido só se o e-mail não está ativo
          │ e o último pedido tem 15 min ou mais (pedidos simultâneos → um só e-mail)
          ▼
        subscribers: pending, expira em 24 h, token SÓ em hash (SHA-256)
        mail: «Confirme a sua newsletter…» com <site>/newsletter/?action=confirm#token=<43 caracteres>
          ▼  (a resposta é sempre a mesma: não revela quem está inscrito)
site ── POST /api/newsletter/action { action: "confirm", token }        ── exige formulários disponíveis
          │ SELECT … FOR UPDATE (pendente e dentro do prazo) → active; token de confirmação apagado
          ▼
        mail: «Bem-vindo ao nosso horizonte» com ?action=unsubscribe#token=<HMAC-SHA256(id, MH_NEWSLETTER_KEY)>
site ── POST /api/newsletter/action { action: "unsubscribe", token }    ── permitido mesmo com os formulários fechados
          ▼
        unsubscribed (a data do primeiro cancelamento mantém-se) + campanhas em fila desse subscritor → cancelled
```

- **Tokens no fragmento** (`#token=…`): o browser nunca o envia ao servidor, por isso não chega aos logs. O `forms.js` lê-o e apaga-o do endereço.
- **Token de cancelamento estável**: HMAC do id do subscritor com `MH_NEWSLETTER_KEY`. As campanhas (Tarefa 10) usam o mesmo. **Mudar esta chave invalida todas as ligações de cancelamento já enviadas.**
- **Composição do e-mail** (`server/communications/mail.js`, `enqueue`): MIME `text/plain` UTF-8 com o `MailComposer` do `nodemailer`: From (`MH_MAIL_FROM`), To, Subject, Date, `Message-ID <id@domínio-do-remetente>`, Reply-To (só mensagens de contacto) e o rodapé com o operador. Fica em `mail.mime` até ser enviado.

## Envio de e-mails por SMTP (Tarefa 9, decisão D5)

```
pedido (formulário, newsletter) ── commit ──► dispatchSoon(ids) ──► waitUntil(dispatch)   (o visitante não espera pelo SMTP)
cron de hora a hora (Tarefa 11)  ── markUncertain ──► dispatch (o que ficou em fila)

dispatch, uma mensagem de cada vez:
  1. claim (transação + pg_advisory_xact_lock):
       limite por hora? (sent + sending + uncertain com sending_since na última hora ≥ MH_SMTP_HOURLY_LIMIT → pára)
       UPDATE … SET state='sending' WHERE id = (SELECT … state='queued' … FOR UPDATE SKIP LOCKED) RETURNING …
       campanha para quem já não está ativo → cancelled (não sai)
  2. SMTP (ligação SMTP do nodemailer: SSL 465 ou STARTTLS obrigatório; certificado verificado; 12 s de timeout)
  3. sent (MIME apagado)
     | failed    — de certeza não foi aceite: falhou a ligar/autenticar, ou o servidor recusou com código 4xx/5xx
                   («O servidor SMTP não confirmou a entrega…», MIME fica para repetir à mão)
     | uncertain — pode ter sido aceite: ligação perdida ou timeout depois de começar a transmitir, sem resposta
                   («Envio interrompido; confirmar entrega antes de repetir.»; nunca repetido)
  4. settleCampaigns: campanha queued sem mais nada em fila ou a sair → sent, ou failed se algum ficou failed/uncertain
```

- **Cada mensagem sai uma só vez:** é reclamada (`queued` → `sending`) e o commit acontece **antes** do envio. Dois `dispatch` ao mesmo tempo (o `waitUntil` e o cron) nunca pegam na mesma.
- **Falha de envio, `failed` ou `uncertain`** (revisão do PR #10): o `createTransport` usa a ligação SMTP do nodemailer diretamente, e não o `sendMail`, para saber em que fase falhou (`deliveryUncertain`). Se a ligação cair depois de o servidor receber os dados, mas antes do «250» final, a mensagem pode já ter sido aceite; repeti-la duplicaria a entrega. Por isso só fica `failed` (e repetível no painel) o que de certeza não saiu, e uma queda antes do DATA também fica `uncertain`, porque não se distingue de uma depois. Qualquer exceção inesperada do transporte também fica `uncertain`. O teste `createTransport com a ligação SMTP real do nodemailer…` prova-o com um servidor SMTP local.
- **Estado das campanhas** (revisão do PR #11): `settleCampaigns` corre em todas as transições terminais de um envio de campanha: depois de cada envio, quando o destinatário já não está ativo (no `dispatch` e ao cancelar a subscrição), no `markUncertain` e no cron. Assim, a campanha nunca fica `queued` para sempre. Repetir um envio `failed` de uma campanha volta a pôr a campanha `queued` na mesma transação, e o `dispatch` volta a fechá-la (`sent`, ou `failed` se outro continuar falhado). Os testes (sem subscritor) não mexem no estado.
- **Cancelamentos simultâneos**: a reconciliação bloqueia as campanhas com `SELECT … ORDER BY id FOR UPDATE` numa transação, antes de calcular o estado numa segunda instrução, limitada aos IDs que foram bloqueados. Se outro cancelamento ainda estiver a terminar, espera pelo commit e a segunda instrução já vê as duas alterações. A ordem dos locks é fixa quando há várias campanhas. O retry também bloqueia uma campanha ainda `queued`, para coordenar com um fecho concorrente. O PGlite serializa as transações; `npm run test:postgres` cobre estas corridas num PostgreSQL temporário real.
- **Função interrompida a meio:** a linha fica em `sending`; passados 15 min, `markUncertain` (chamado pelo cron) passa-a a `uncertain` com «Envio interrompido; confirmar entrega antes de repetir.». **Nunca** é repetida automaticamente, nem um `failed`; um `uncertain` também não pode ser repetido pelo painel.
- **Só envia com `smtpConfigured`** (`MH_MAIL_MODE=smtp`, `MH_SMTP_HOST`, `MH_MAIL_FROM`). Em modo `local` nada sai, nem linhas que estejam em `queued`. A abertura dos formulários ao público continua a exigir `ready` (decisão D9).
- **Logs:** só «[mh] envio SMTP falhou» ou «[mh] envio em segundo plano falhou»; nunca o erro do servidor (pode ter endereços, o utilizador ou o host).

## Painel de comunicações e campanhas (Tarefa 10)

Todas as rotas exigem sessão (401 antes de ler o corpo); os POST exigem JSON da mesma origem (403).

| Rota | O que faz |
|---|---|
| `GET /api/communications` | o mesmo JSON do Python: `config`, `submissions` (200), `subscribers` (200), `mail` (100), `campaigns` (50), `counts`. Datas em segundos; `stores` em texto JSON; `filename = "curriculo.pdf"` quando há CV; `flyer` 0/1 |
| `GET /api/communications/cv/:id` | o PDF do Blob privado, por *stream*, como anexo `curriculo.pdf`, `Cache-Control: no-store`. Id fora de `[0-9a-f]{32}`, mensagem sem CV ou ficheiro em falta → 404 «Ficheiro indisponível.» |
| `GET /api/communications/mail/:id` | o `.eml` (ou `?preview=1` → `{subject, body}`), só para envios `local` |
| `POST /api/communications/campaign` | guarda o rascunho (só um `draft` pode ser alterado) |
| `POST /api/communications/test` | teste para `MH_TEST_EMAIL` (ou a caixa local em modo `local`). Em produção exige SMTP configurado, mas **não** `ready` (decisão D9). A campanha fica em rascunho |
| `POST /api/communications/send` | envio real para os subscritores ativos; exige `ready` (D9). Campanha → `local` ou `queued`; sai em segundo plano até 240 s, o resto fica para o cron |
| `POST /api/communications/delete` | apaga o CV no Blob privado e depois o pedido e os e-mails ligados. Se o Blob falhar, nada é apagado (503) |
| `POST /api/communications/status` | `new` ↔ `handled` |
| `POST /api/communications/retry` | só `failed` → `queued` (e envia logo); `uncertain` nunca volta à fila por esta via |

- O e-mail de cada subscritor leva a ligação de cancelamento estável (HMAC do id com `MH_NEWSLETTER_KEY`).
- Os envios de teste de uma campanha (`subscriber_id` NULL) não contam para o estado final da campanha.

## Cron de hora a hora e retenção (Tarefa 11)

```
Vercel (só produção, minuto 17 de cada hora) ── GET /api/cron/hourly + Authorization: Bearer $CRON_SECRET
  0. espera          SELECT 1 até a base responder: uma tentativa por 10 s, no máximo 90 s (Neon a acordar)
  1. markUncertain   sending há > 15 min → uncertain
  2. purge           uma regra de cada vez; uma regra que falhe não impede as outras
  3. settleCampaigns rede de segurança: fecha as campanhas em fila sem envios pendentes
  4. dispatch        até 200 mensagens, usando o que resta dos primeiros 240 s; limite por hora
→ 200 com os totais, ou 500 com errors: [nomes dos passos que falharam]
```

- **Autenticação:** comparação em tempo constante com `Bearer <CRON_SECRET>`. Sem `CRON_SECRET` (fora de produção) responde sempre 401, sem tocar na base de dados.
- **Retenção:** a do Python (pedidos 180 dias, e-mails 7 dias exceto `queued`/`sending`, pendentes 24 h depois de expirarem, cancelados 90 dias), mais sessões e limites expirados, folhetos pendentes com mais de 24 h e os ficheiros que ficaram sem dono (CV sem pedido, PDF do folheto que já não é o atual nem o publicado). A tabela completa está em [OPERACAO.md](OPERACAO.md#cron-de-hora-a-hora-tarefa-11).
- **Retenção antes do SMTP:** as limpezas terminam antes de começar a enviar. Os 240 s limitam o início de novos envios, não o envio em curso; o tempo das limpezas e dos passos anteriores é descontado desse orçamento. Se um envio iniciado perto do limite ultrapassar os 300 s da função, a retenção já foi executada. Sem tempo disponível, a fila fica para a próxima hora.
- **Dados pessoais primeiro no Blob:** um pedido antigo só sai da base de dados depois de o CV ter sido apagado do Blob privado (ou já não existir). Um grupo de CV que falha é dividido em duas metades, que vão para o fim da fila: o orçamento reparte-se nível a nível por todos os grupos falhados, em vez de se esgotar a isolar o primeiro. O conjunto das eliminações de CV tem um limite de 40 chamadas e 20 s, com `AbortSignal` passado ao SDK; num corte geral do Blob não tenta centenas de pedidos nem impede eliminar pedidos sem CV e executar outras regras. Pedidos com CV falhado ou por verificar ficam para a hora seguinte.
- **Cursor da limpeza dos CV:** a migração `0003_cursor_limpeza_cv` acrescenta a `submissions` duas colunas sem dados pessoais. `cv_failed_at` é o momento em que o CV esteve numa chamada ao Blob que falhou. `cv_retry_size` é o tamanho do grupo em que volta a ser tentado: metade do grupo que falhou, até 1 (isolado). A fila de cada execução começa pelos CV que nunca falharam (em lotes de 100). Seguem-se os grupos por resolver, os que falharam há mais tempo primeiro, e no fim os CV já isolados, que só usam o orçamento que sobra. A subdivisão continua na execução seguinte em vez de recomeçar: cada falha reduz um grupo para metade, por isso os CV que podem ser apagados acabam sempre por sair. Um CV que não chegou a ser tentado mantém o lugar e o tamanho. Exemplo nos testes: 500 expirados, 100 CV antigos sempre indisponíveis e um em cada um dos outros quatro lotes. Saem 336 na primeira hora, 24 na segunda e os 396 possíveis em nove. Custo conhecido: depois de uma falha longa do Blob, os CV afetados podem ficar em grupos pequenos e sair a um ritmo de até 40 chamadas por hora. É um atraso de horas, dentro dos 180 dias. Mesmo com sucesso parcial, a execução devolve 500, com o total realmente eliminado e `errors: ['submissions']`.
- **Falhas de campanha depois da retenção:** a migração `0002_falhas_campanha` acrescenta apenas `had_purged_failure`. A eliminação do histórico e dos e-mails ligados a pedidos/subscritores marca esse indicador na mesma transação se saiu uma falha de envio real; nenhum dado pessoal do e-mail é conservado. `settleCampaigns` considera o indicador, por isso uma campanha com uma falha já apagada não passa a `sent` quando os envios restantes terminam. O retry de uma falha ainda presente mantém o comportamento anterior.
- **Na dúvida, um ficheiro fica:** os ficheiros sem dono só são apagados com mais de 1 h (o pedido que os gravou pode ainda estar a meio); um PDF do folheto também exige que o conteúdo não mude há 1 h (a CDN pode ainda servir o snapshot antigo) e que o snapshot publicado (`publicado/conteudo.json`, parte `pdf`) tenha sido lido. O cron lê-o com o mesmo `readSnapshot` que serve `/data/folheto-publicado.pdf`, por isso nunca apaga o PDF que o site está a mostrar (teste `o PDF que o publishSnapshot publicou nunca é tratado como sem dono…`).

## Ficheiros

- `server/communications/fields.js`: `CommunicationError`, `field` e `emailAddress`, partilhados.
- `server/communications/newsletter.js`: `subscribe`, `tokenAction`, `unsubscribeToken` e as rotas `/api/newsletter/*`.
- `server/communications/forms.js`: `ready`, `publicConfig`, `guard` e `publicRequest` (também usados pela newsletter), `submit` e as rotas `/api/messages`, `/api/careers` e `/api/communications/config`.
- `server/communications/dashboard.js`: rotas privadas do painel de comunicações (leitura, CV, `.eml`, eliminar, estado, repetir).
- `server/communications/campaigns.js`: `saveCampaign` e `sendCampaign`.
- `server/maintenance.js`: `runHourly`, `purge` e a rota `GET /api/cron/hourly`.
- `server/communications/mail.js`: `compose` e `enqueue` (fila), `dispatch`, `dispatchSoon`, `markUncertain`, `smtpConfigured` e `createTransport` (envio); `readText` (pré-visualização no painel).
- `server/content/base.js`: lê `conteudo/base/{lojas,folheto,config,legal}.json` uma vez por instância. Estes ficheiros entram na função pelo `includeFiles` do `vercel.json`.
- `server/content/validate.js`: `validateStore`, `validateStores`, `validateSlots`, `validateFlyerMetadata` e `inspectPdf`, com as mesmas mensagens do Python.
- `server/content/repository.js`: lojas e folheto na base de dados.
- `server/content/publish.js`: `publishSnapshot` e as leituras públicas (`readPublic`).
- `server/content/routes.js`: as rotas das lojas e as leituras públicas.
- `server/content/flyer.js`: o token de envio, `PUT`/`DELETE /api/flyer` e a importação.
- `public/assets/vendor/vercel-blob/`: `client.mjs` (gerado por `scripts/vendor-blob-client.mjs`), `LICENSE` e `VERSION`.
