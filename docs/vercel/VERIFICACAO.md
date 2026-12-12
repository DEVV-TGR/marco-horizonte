# Tarefa 13 — verificação ponta a ponta

## Estado da verificação (atualizado a 12/12/2026)

**Ainda não autoriza produção.** O teste de e-mail está concluído: aceitação SMTP, receção na caixa de entrada e SPF/DKIM/DMARC aprovados. Os percursos completos no navegador (formulários públicos, download do CV, teclado, diálogos e telemóvel) passaram **localmente**, com as correções descritas em [Verificação local no navegador](#verificação-local-no-navegador--tarde-de-11122026). A 12/12/2026 foram repetidos na **preview final de `reescrita/vercel`** (PRs #11–#14 integrados, migração `0003` aplicada em dev e preview): download do CV, teclado, diálogos, menus e telemóvel passaram; resultados em [Preview final](#preview-final-de-reescritavercel--12122026). O cabeçalho `Set-Cookie` de um novo login foi confirmado manualmente pelo Tomás no ambiente publicado. Para os formulários públicos, o Tomás decidiu a 12/12/2026 aceitar a evidência local, sem ativar o SMTP na preview: não foram submetidos no navegador na preview final.

- Preview verificada: https://marco-horizonte-c9vnssx7y-dev-plus1.vercel.app
- Deployment: `dpl_GgH78b7ttwKSKzfXhbSDndzmeAmL`, pronto, região `fra1`.
- Código da preview: `68147bcaf5b2b2076ffa2ed2b5e89bca58adebca`, ramo `codex/t12-remover-python`, PR #13 (Tarefa 12).
- Os PRs #11, #12 e #13 ainda estavam abertos. Os #11 e #12 tinham `CHANGES_REQUESTED`; isso exige nova aprovação, mas não prova que os problemas assinalados continuem no código atual.
- Verificação por automação, com sessão de teste disponibilizada pelo Tomás. Na primeira passagem, sem envio real de correio; no ensaio SMTP posterior, uma única mensagem interna expressamente autorizada. Sem dados de visitantes ou alterações em produção.

A preview da Tarefa 12 contém o trabalho acumulado. **Não é a preview final de `reescrita/vercel`** pedida pelo plano. Repetir os controlos depois da integração dos PRs aprovados.

## Preview final de `reescrita/vercel` — 12/12/2026

- Deploy: `dpl_HRetske5Cs2o9DaSJnoxQtyhoNot` (Ready, Preview), alias estável `marco-horizonte-git-reescrita-vercel-dev-plus1.vercel.app`, commit `2a76e8d` (merge do #14). O conteúdo é igual ao do ramo do #14 já aprovado.
- No commit `2a76e8d`: `node scripts/test.mjs` com saída 0 (292/292 servidor, 5/5 menu, 7/7 painel), `npm run check` com 48 módulos e `node --test tests/postgres/*.test.mjs` 6/6, em Node 24.22.3.
- Base: ramo `preview` do Neon, com `0001`–`0003`. Correio em modo `local` (`/api/communications/config`: `available: true`, `testMode: true`, privacidade `2026-12-02`). Sem variáveis alteradas, sem bypass criado e sem SMTP real.
- Login feito pelo Tomás no browser integrado; a palavra-passe não passou pela automação. O resto foi observado por automação, cerca das 00:27–00:50 (Europe/Lisbon). Sem dados pessoais: só a conta de teste e ficheiros sintéticos.

**Primeiro passo, antes de integrar o #14.** Na preview de `eb3e303`/`68e6671` (#12 e #13 integrados, #14 não), «Marcar como tratado» nas Candidaturas voltou ao separador Mensagens e deixou o foco no `body`: o defeito 1. As sete correções da verificação local estavam só no #14, por isso o #14 foi integrado (`2a76e8d`, com autorização do Tomás) antes de continuar. Os resultados do servidor abaixo (sessão, candidatura e download) foram obtidos nessa preview anterior; o #14 não muda esse código. Os de teclado, telemóvel e smoke são da preview de `2a76e8d`.

- [x] **Sessão:** depois do novo login (no registo de rede: sessão 401 → `POST /api/auth/login` 200 → sessão 200), `/api/auth/session` devolveu `authenticated: true`, conta de teste, `contentMode: server`, `no-store` e **479 minutos** até `expiresAt`. O cookie não aparece em `document.cookie` (HttpOnly). A sessão sobreviveu ao novo deploy (475 minutos depois do merge do #14).
- [x] **`Set-Cookie` do login no ambiente publicado — confirmado manualmente pelo Tomás** a 12/12/2026, 12:02 (Europe/Lisbon, pelo cabeçalho `date`), no Chrome dele, nas ferramentas de programador (Network, com «Preserve log»): `POST /api/auth/login` → 200 com `set-cookie: mh_panel_session=…; Path=/; Max-Age=28800; HttpOnly; SameSite=Lax; Secure`. Na mesma resposta: `cache-control: no-store`, `strict-transport-security: max-age=63072000; includeSubDomains; preload`, `x-robots-tag: noindex`, `nosniff`, `DENY`, `frame-ancestors 'none'` e `strict-origin-when-cross-origin`; servida pela região `fra1`. O valor do cookie não foi registado. O browser integrado não mostra os cabeçalhos da resposta e a automação não faz login, por isso este passo só podia ser confirmado pelo Tomás.
- [x] **Candidatura por HTTP** (PDF gerado no navegador, sem dados pessoais): 4 299 162 bytes → 400 «Envie o currículo em PDF, até 4 MB.»; 4 089 447 bytes → 200, `testMode: true`, «Pedido registado para teste na caixa de saída local».
- [x] **Download do CV com sessão:** `GET /api/communications/cv/<id>` → 200, `application/pdf`, `attachment; filename="curriculo.pdf"`, `no-store`, 4 089 447 bytes e **o mesmo SHA-256** do PDF enviado (`95c95614…44ac7571`). O link «Descarregar currículo» do painel aponta para o mesmo pedido.
- [x] **Painel só com teclado** (`2a76e8d`): ordem de Tab lógica (saltar para o conteúdo, logótipo, secções, «Abrir o site», «Terminar sessão», «Ver site», conteúdo). Candidaturas: «Marcar por ler» e «Marcar como tratado» mantêm o separador e o pedido aberto e põem o foco no botão da mesma linha (defeito 1 corrigido). «Eliminar pedido»: diálogo modal «Confirme a ação», foco inicial em «Voltar», Tab preso entre «Voltar» e «Confirmar», Escape fecha e devolve o foco ao botão. Confirmado: o foco vai para «Pedido eliminado.» (visível no ecrã), Candidaturas passa a 0 e o CV responde **404 «Ficheiro indisponível.»**.
- [x] **Telemóvel, painel:** em 390 × 844 e 320 × 700, as seis secções (Visão geral, Folheto, Lojas, Mensagens e CV, Newsletter, Definições) com largura do documento igual à do ecrã. Menu de gestão: ao abrir, o foco passa para as opções; Escape fecha e devolve o foco ao botão.
- [x] **Telemóvel, site:** em 320 × 700, `/`, `/contactos/`, `/trabalhe-connosco/`, `/newsletter/`, `/privacidade/`, `/cookies/` e `/informacao-legal/` sem deslocamento horizontal. Menu do site: ao abrir, o foco vai para «O nosso horizonte», o Tab continua dentro do menu, Escape fecha e devolve o foco a «Abrir menu». O viewport foi reposto no fim.
- [x] **Logout:** «Terminar sessão» por teclado → `/login/?signedOut=1` com «A sessão foi terminada.»; `/api/auth/session` → 401 `{"authenticated":false}`.
- [x] **Smoke, 17/17**, sem sessão da aplicação, com os mesmos controlos de `scripts/smoke.mjs` corridos dentro da página (o cookie do SSO da Vercel chega à aplicação; não foi criado nenhum bypass). Limite: no navegador o redirecionamento de `/painel/` é seguido, por isso confirmou-se o destino `/login/?next=%2Fpainel%2F` na mesma origem, mas não se leram o código 303 nem o `no-store` dessa resposta (verificados na preview anterior com `scripts/smoke.mjs`, e cobertos pelos testes do servidor).
- [x] **Formulários públicos: decisão do Tomás (12/12/2026) — aceita a evidência local.** Não foram submetidos no navegador nesta preview: com o correio em modo `local` ficam desativados (`testMode`), e o Tomás preferiu não ativar `MH_MAIL_MODE=smtp`. A evidência é a da [verificação local](#verificação-local-no-navegador--tarde-de-11122026) (mesmo código, servidor de captura de correio), mais as APIs reais desta preview testadas por HTTP (candidatura acima). Isto é uma aceitação de evidência, não uma submissão no ambiente publicado.

**Limpeza:** a candidatura sintética foi eliminada pelo painel (CV a 404). A sessão de teste terminou. A mensagem local da candidatura fica na caixa de saída, sujeita à retenção. Não se apagaram registos anteriores.

**Nota sem correção nesta tarefa:** o aviso de cookies tapa o botão «Terminar sessão» também no computador (1092 × 1110), até ser ocultado; por teclado o foco chega ao botão, mas fica escondido atrás do aviso. Já estava anotado para telemóvel.

## Verificação HTTP

Criado `scripts/smoke.mjs`. Faz apenas GET, não segue redirecionamentos, não abre sessão, não altera dados nem cria bypass automaticamente. Retorna código 1 se qualquer controlo falhar.

```sh
node scripts/smoke.mjs https://<preview>
```

Resultado real na preview acima: **17/17 controlos aprovados**, usando um bypass temporário expressamente autorizado pelo Tomás:

- [x] `/`: HTTP 200, HTML e os quatro cabeçalhos configurados (`nosniff`, `DENY`, `frame-ancestors 'none'`, `strict-origin-when-cross-origin`). Isto não é uma auditoria completa da CSP.
- [x] `/api/saude`: HTTP 200 e `ok: true`.
- [x] `/data/lojas.json`: HTTP 200, JSON com nove lojas identificadas e distintas.
- [x] `/data/folheto.json`, `/data/config.json`, `/data/legal.json`: HTTP 200 e objetos JSON não vazios.
- [x] `/painel/` sem sessão: HTTP 303 para `/login/?next=%2Fpainel%2F`, na mesma origem, com `no-store`.
- [x] `/api/xpto`: HTTP 404 e erro público esperado.
- [x] `/api/auth/session`, `/api/content` e `/api/flyer` sem sessão: HTTP 401 e `no-store`.
- [x] Os quatro módulos JS privados e os dois CSS do painel sem sessão: HTTP 401 e `no-store`. As respostas privadas também têm de conter o JSON de autenticação da aplicação; um 401 HTML da plataforma não passa.

Sem bypass, os mesmos pedidos recebem HTTP 302 para o SSO da Vercel. O script trata esse caso como bloqueio, nunca como aprovação da aplicação. Aceita uma credencial previamente autorizada através de `VERCEL_AUTOMATION_BYPASS_SECRET`, fornecida pelo ambiente, nunca pela linha de comandos ou por ficheiros versionados. O script não gere a criação ou revogação dessa credencial.

Nesta execução, o segredo foi criado e revogado no endpoint específico de bypass, mantido apenas em memória, com revogação num bloco `finally`. A resposta de revogação confirmou a ausência do segredo criado. Outras credenciais não foram alteradas. A tentativa inicial de guardar a configuração completa foi rejeitada pela revisão automática; não foi executada.

## Sessão, lojas e folheto

- [x] Painel acessível com a sessão da conta de teste; `/api/auth/session` confirmou autenticação, expiração e modo `server`.
- [x] Logout: apresentou «A sessão foi terminada.»; voltar a `/painel/` encaminhou para o login.
- [x] Acesso sem sessão confirmado também por HTTP, sem cookies da aplicação.
- [x] Novo login: na etapa SMTP, o Tomás preencheu as credenciais na Preview da T13; depois de devolver o controlo, o painel ficou acessível e `/api/auth/session` confirmou autenticação e modo `server`. O endpoint apresentou `expiresAt: 1797030240393`, com cerca de 475 minutos restantes quando foi consultado. A palavra-passe não passou pela automação. Repetir este percurso na preview final do ramo de integração.
- [x] Validação de oito horas no ambiente publicado (fechada a 12/12/2026: `Max-Age=28800` confirmado pelo Tomás na preview final, ver [Preview final](#preview-final-de-reescritavercel--12122026); não se esperou oito horas): o prazo está coberto nos testes de cookie/expiração e o endpoint devolveu `expiresAt`; não se esperou oito horas nem se inspecionou o `Set-Cookie` de um novo login na preview. **Localmente** (servidor E2E abaixo, mesmo código) o `Set-Cookie` de um login foi `Path=/; Max-Age=28800; HttpOnly; SameSite=Lax; Secure`, e a sessão indicou 480 minutos. Na preview da T13 com as correções (commit `d7085b2`), depois de um novo login feito pelo Tomás a 11/12/2026: `/api/auth/session` autenticado, modo `server`, **480 minutos** até `expiresAt`, e o cookie invisível ao JavaScript (HttpOnly). As ferramentas da automação não mostram o cabeçalho `Set-Cookie` da resposta, por isso o `Max-Age=28800` foi lido só no servidor local; na preview pode confirmar-se manualmente nas ferramentas de programador do navegador (Application → Cookies).
- [x] Lousada: mudar o nome para `Lousada · teste T13`, guardar, confirmar na página pública e usar «Repor dados». Confirmado o nome original `Lousada` no site depois da reposição.
- [x] Folheto: carregar `folheto-exemplo.pdf` (4 páginas), definir validade de 11 a 17/12/2026 e guardar como ensaio. Confirmados a validade pública e o leitor com «Página 1 de 4».
- [x] Substituir pelo `folheto-fornecido.pdf` (2 páginas); confirmado «Folheto guardado no servidor».
- [x] «Repor exemplo»: confirmado «Folheto de exemplo reposto.» e, depois de recarregar o painel, o folheto original de exemplo com 2 páginas.
- [x] O leitor público fechou com Escape.

## Mensagens, candidaturas e newsletter

`GET /api/communications/config` confirmou `available: true`, `testMode: true` e versão de privacidade `2026-12-02`. O modo de correio permaneceu `local`.

Os formulários públicos desativam o envio quando `testMode` é verdadeiro (`public/js/forms.js`). Por isso, as submissões abaixo foram feitas por HTTP às APIs reais da preview; a consulta, confirmação, cancelamento e eliminação foram verificados no navegador. **Não equivalem a uma submissão completa através dos formulários públicos.**

- [x] Mensagem sintética: POST `/api/messages` devolveu HTTP 200, referência e `testMode: true`; conteúdo correto visível em «Mensagens e CV». Pedido de teste eliminado pelo painel.
- [x] CV de **3,9 MiB = 4 089 447 bytes**: POST multipart `/api/careers` devolveu HTTP 200 e referência; candidatura visível no painel. PDF sintético, sem dados pessoais reais.
- [x] CV de **4,1 MiB = 4 299 162 bytes**: HTTP 400, «Envie o currículo em PDF, até 4 MB.» O limite implementado é `4 × 1024 × 1024` bytes.
- [x] Eliminar candidatura pelo painel: passou de 1 para 0 candidaturas. Confirmado na consola Vercel, store **`mh-privado-testes`**: o caminho exato do CV existia antes (PDF, 4,09 MB decimais); depois da eliminação e recarregamento, «There are no blobs that match your search».
- [ ] *(Primeira tentativa, 11/12/2026; substituída pelo ponto seguinte e pela [preview final](#preview-final-de-reescritavercel--12122026), onde passou.)* Descarregar o CV com sessão e confirmar o conteúdo recebido **na preview**: a ferramenta do navegador falhou durante a espera do download; não há evidência suficiente para aprovar este passo na preview. O pedido sintético foi depois eliminado para verificar a remoção no Blob. **Localmente** este passo está feito (ver abaixo): ficheiro idêntico byte a byte ao enviado.
- [x] Download do CV com sessão **na preview da T13** (commit `d7085b2`, 11/12/2026, depois do login do Tomás): candidatura sintética por HTTP com um PDF gerado no navegador (4 089 447 bytes, sem dados pessoais; resposta de modo de teste local). Pelo painel, o pedido com sessão a `/api/communications/cv/<id>` devolveu 200, `application/pdf`, `attachment; filename="curriculo.pdf"`, `no-store`, 4 089 447 bytes e o **mesmo SHA-256 do PDF enviado**. O browser integrado não gravou o ficheiro em Transferências nesta preview (no servidor local gravou), por isso a comparação foi feita sobre a resposta autenticada. Depois, «Eliminar pedido» só com teclado: o separador Candidaturas manteve-se, o foco foi para «Pedido eliminado.», o CV passou a 404 «Ficheiro indisponível.» e não ficou cópia na caixa de saída.
- [x] Newsletter: inscrição sintética via API; confirmação aberta pela mensagem local no painel; «Inscrição confirmada. Bem-vindo ao nosso horizonte!» e estado «Confirmado» no painel; cancelamento pela ligação de boas-vindas e «Subscrição cancelada. Deixará de receber a newsletter.».
- [x] Campanha sintética: guardar rascunho, «Enviar teste» e «Simular envio». Confirmadas «Teste criado na caixa de saída local», «1 mensagem criada para teste local» e estado «Teste local».
- [x] Submissão dos formulários públicos de mensagens, candidaturas e newsletter no navegador, incluindo a recusa do CV no frontend, num ambiente de teste em que o envio está disponível pelas regras normais: feito **localmente** no servidor E2E (ver abaixo), sem forçar botões nem alterar flags.
- [x] O mesmo na preview final: **o Tomás aceitou a evidência local a 12/12/2026**, sem ativar `MH_MAIL_MODE=smtp` (ver [Preview final](#preview-final-de-reescritavercel--12122026)).

Limpeza: loja e folheto repostos; mensagem e candidatura desta execução eliminadas; newsletter sintética cancelada; sessão terminada. A campanha e as mensagens locais da newsletter permanecem como evidência de teste, sujeitas à retenção existente. Não foram eliminados registos de ensaios anteriores.

## Computador, telemóvel e teclado

- [x] Computador: edição/reposição de loja, folheto, consultas e eliminação de pedidos, campanhas, confirmação e cancelamento de newsletter.
- [x] Contactos e candidatura em viewport 390 × 844: largura do documento igual a 390 px, sem overflow horizontal; envio indisponível em modo local, como previsto.
- [x] Página inicial em viewport 320 × 740: largura do documento igual a 320 px; conferida visualmente após carregamento. O viewport temporário foi reposto.
- [x] Escape fecha o leitor de PDF.
- [x] Percurso completo só por teclado, foco nos diálogos e navegação móvel do painel/formulários: feito **localmente** (ver abaixo); encontrou sete defeitos, todos corrigidos com testes. Repetir na preview final.
- [ ] Telemóvel físico e tecnologia de apoio: não verificados.

## Verificações locais

- Atualização de 11/12/2026 (tarde), depois das correções abaixo, sempre com Node 24.22.3: `node scripts/test.mjs` com saída 0 (**289/289** testes do servidor, os scripts do site e os 12 testes novos de foco e menus), `node scripts/check.mjs` com **48 módulos válidos**, `npm run test:postgres` **4/4** e o smoke contra o servidor E2E local **17/17**.
- Suite completa (`node scripts/test.mjs`, o comando de `npm test`), na execução anterior: **285/285 testes Node do servidor aprovados**, além das suites do site, saída 0, em **Node 24.22.3** incluído na app. A execução anterior em Node 26.5.0 também passou antes das duas correções finais.
- `npm run check`: **47 módulos válidos**, saída 0; `node --check scripts/smoke.mjs` e `git diff --check` também passaram.
- `npm run test:postgres`: **4/4 aprovados**, saída 0, repetidos com Node 24.22.3, cluster PostgreSQL local descartável; sem acesso ao Neon.
- Os sete testes do smoke cobrem leitura por HTTP local real, SSO sem seguir redirecionamentos, JSON/cabeçalhos/saúde inválidos, painel exposto, validação da origem, bypass sem exposição nos resultados, segredo malformado em erros de transporte e recusa de 401 com HTML ou corpo privado.
- O primeiro ensaio no sandbox teve duas falhas por `listen EPERM`; o PostgreSQL também foi bloqueado por memória partilhada. As execuções com as permissões locais necessárias passaram; esses bloqueios não foram contados como defeitos do produto.
- O `npm exec` disponível manteve Node 26, apesar da seleção de `node@24`; essas tentativas não contam como prova de Node 24. A execução final usou explicitamente `/Applications/ChatGPT.app/Contents/Resources/node`, cuja versão foi confirmada como 24.22.3. Sintaxe e PostgreSQL também foram repetidos com esse binário.

A revisão independente encontrou dois problemas importantes no script, corrigidos com testes observados a falhar antes da correção e a passar depois: erros de transporte podiam incluir um segredo malformado; 401 de plataforma podia contar como bloqueio válido. O smoke corrigido voltou a passar 17/17 na preview, com nova credencial temporária revogada no fim. A revisão não repetiu as operações remotas; essa evidência pertence à execução descrita acima.

Os dois pontos menores do script foram resolvidos a 11/12/2026, com testes observados a falhar antes: o MIME compara-se sem parâmetros e por igualdade (`text/html`, `application/json`; um `application/json-seq` já não passa) e `no-store` tem de ser uma diretiva própria do `Cache-Control`. Há um teste explícito de que o smoke nunca envia `Cookie`, mesmo depois de um `Set-Cookie`.

## SMTP real — envio, receção e autenticação confirmados

- [x] Configurar **apenas Preview** com SMTP, remetente e `MH_TEST_EMAIL` interno autorizado. A configuração inicial não tinha essas variáveis; foram acrescentadas apenas ao ramo da T13. Não foram lidos valores de produção.
- Remetente e destinatário de teste confirmados pelo Tomás nesta sessão: **`suporte@marcohorizonte.pt` → `developerplusteam@gmail.com`**. A palavra-passe deve ser introduzida diretamente na Vercel. A preparação fica limitada ao ramo de Preview `codex/t13-verificacao-preview`, mantendo `MH_MAIL_MODE=local` até ao ensaio controlado.
- Configuração guardada: `MH_SMTP_HOST`, `MH_SMTP_PORT`, `MH_SMTP_SECURITY`, `MH_SMTP_USER` (Secret), `MH_MAIL_FROM`, `MH_TEST_EMAIL` e `MH_MAIL_MODE`, todas **apenas Preview + ramo `codex/t13-verificacao-preview`**. O Tomás introduziu `MH_SMTP_PASSWORD` como Secret diretamente na Vercel; foi confirmada a existência e o âmbito, sem ler ou revelar o valor.
- [x] Teste limitado ao destinatário interno autorizado. Criado um rascunho próprio, sem ligação ao folheto; usado apenas «Enviar teste». `sendCampaign(..., { test: true })` envia a `MH_TEST_EMAIL` e `dispatchSoon` restringe o despacho aos IDs acabados de criar; o cron não corre na Preview. Os outros 12 envios visíveis permaneceram em «Teste local» e a campanha permaneceu em «Rascunho».
- [x] Em **11/12/2026 às 15:05 (Europe/Lisbon)**, clicar uma única vez em «Enviar teste» criou a mensagem **`[TESTE] T13 · teste SMTP · 11/12/2026`** para `developerplusteam@gmail.com`. O painel passou de 12 para 13 envios; depois de atualizar, a mensagem passou de «A enviar» para **«Aceite pelo SMTP»**. Isto comprova a aceitação pelo fornecedor, não a entrega na caixa de entrada.
- [x] O Tomás confirmou nesta conversa que a mensagem chegou à **caixa de entrada** de `developerplusteam@gmail.com`. Verificação manual do destinatário; não houve acesso automatizado à caixa de correio.
- [x] O Tomás forneceu o resumo de «Mostrar original» do Gmail para esta mesma mensagem: **SPF PASS**, **DKIM PASS** com domínio **`marcohorizonte.pt`** e **DMARC PASS**. A mensagem `<a0bffe8368556c2456c5a8b4b1b0244b@marcohorizonte.pt>`, com o remetente, destinatário, assunto e data do ensaio, foi entregue em **6 segundos**. Fonte: evidência do Gmail fornecida pelo destinatário nesta conversa, sem acesso automatizado à caixa. O resumo identifica o IP de saída `185.201.19.183`, diferente dos IPs levantados na Fase 0b; o resultado SPF desta entrega foi PASS, sem extrapolar para outros envios.
- [x] Reposto `MH_MAIL_MODE=local` no mesmo ramo, criado o deploy de reposição e confirmado no alias estável: `GET /api/communications/config` apresentou `available: true`, **`testMode: true`**, `privacyVersion: "2026-12-02"`.
- [x] Resultado registado em `REGISTO.md`, com os limites acima. Nenhum outro envio SMTP foi pedido; não houve repetição do teste nem envio de campanha.

Deploys desta etapa, todos Preview do commit `8ff8a48`: carregamento da configuração em modo local `dpl_252SEKjJnQLmhSKJCrur8P3q6a4N`; ensaio SMTP `dpl_DEEGLfqeWp3mR72GfvNiWVjJJPnQ` (`marco-horizonte-o37zuq4z8-dev-plus1.vercel.app`); reposição local **`dpl_DVxwUh2i7qeLHLwHGdEZ5U6ackGF`**, estado Ready, URL `marco-horizonte-f6n5wjkvp-dev-plus1.vercel.app`. Alias estável: `marco-horizonte-git-codex-t13-verificacao-preview-dev-plus1.vercel.app`. O redeploy muda o alias; os deploys anteriores permanecem no histórico da Vercel com a configuração incorporada no respetivo build.

- [x] **Fecho do ensaio (revisão do Adriano no #14):** mudar variáveis só afeta deploys novos, por isso o deploy do ensaio `dpl_DEEGLfqeWp3mR72GfvNiWVjJJPnQ` (`marco-horizonte-o37zuq4z8-dev-plus1.vercel.app`) continua com `MH_MAIL_MODE=smtp` e a credencial. A 11/12/2026, cerca das 21:00 (Europe/Lisbon), `vercel inspect` mostrava-o **Ready**, protegido pelo SSO da Vercel; o alias estável aponta para outro deploy (`dpl_HjRNR3Hq8s4ciD9mgZDGYkFH7dCj`, modo local). É o único deploy criado com o modo `smtp`: o de carregamento e o de reposição estão em modo local. **Fechado a 11/12/2026, cerca das 21:10 (Europe/Lisbon), com autorização do Tomás nesta conversa:** `vercel remove dpl_DEEGLfqeWp3mR72GfvNiWVjJJPnQ --safe` (só esse ID; `--safe` recusaria um deploy com alias ativo) removeu 1 deployment. Verificado a seguir: `vercel inspect` já não o encontra, o deploy não aparece em `vercel ls`, e `GET https://marco-horizonte-o37zuq4z8-dev-plus1.vercel.app/api/communications/config` responde **404 `DEPLOYMENT_NOT_FOUND`**. O alias estável do ramo continua Ready, noutro deploy em modo local. Não há outro deploy criado com `MH_MAIL_MODE=smtp`. Os deploys posteriores do ramo T13 têm as variáveis SMTP, mas em modo `local` cada mensagem nova é gravada no estado `local` e não entra na fila de envio (`server/communications/mail.js`).

## Verificação local no navegador — tarde de 11/12/2026

Para testar os formulários públicos sem forçar botões, sem mexer em flags e sem enviar e-mails, criou-se `tests/e2e/server.mjs` (`npm run e2e:server`). Serve o site e a função reais (`public/`, `vercel.json`, `server/app.js`) e só troca o que está à volta: Postgres local descartável (nunca lê `DATABASE_URL` nem o Neon), Blob em memória e correio em modo `smtp` ligado a um servidor de captura em `127.0.0.1`. Com o correio em `smtp`, a configuração pública fica `available: true, testMode: false` e os formulários ficam ativos pelas regras normais. As mensagens capturadas veem-se em `/__e2e/mail`. Conta do painel: `e2e@example.test`, que só existe nessa base descartável. O envio direto do folheto para o Blob não funciona neste servidor (verificado na preview).

Navegador: Chromium do browser integrado do Claude Code, em `http://localhost:3101`, com dados sintéticos. Observado por automação; nada disto foi confirmado manualmente pelo Tomás.

**Formulários públicos, só com teclado**
- [x] Contactos: ordem de Tab lógica e contorno de foco visível; sem aceitar a privacidade, a validação do navegador foca a caixa e nada é enviado; com a privacidade, «Pedido registado. A equipa irá recebê-lo por e-mail.», foco na mensagem, campos limpos, e-mail capturado com `Reply-To` do visitante e acentos certos.
- [x] Candidatura (os ficheiros foram postos no campo por programa, porque o seletor de ficheiros do sistema não é controlável pela automação): sem loja, «Selecione pelo menos uma loja.»; **4,1 MiB (4 299 162 bytes) recusado no próprio navegador** com «Escolha um currículo em PDF, até 4 MB.» e **nenhum pedido enviado**; PDF falso recusado com «O ficheiro escolhido não é um PDF válido.», sem pedido; **3,9 MiB (4 089 447 bytes) aceite**, um único POST, CV gravado no Blob com 4 089 447 bytes e e-mail só com a referência.
- [x] Newsletter: inscrição na página inicial → e-mail de confirmação capturado → a página limpa o token do endereço → «Inscrição confirmada. Bem-vindo ao nosso horizonte!». Cancelamento pela ligação do e-mail da campanha, em 390 px: «Subscrição cancelada. Deixará de receber a newsletter.».

**Painel**
- [x] Login errado → «O utilizador ou a palavra-passe não estão corretos.», com o foco de volta na palavra-passe; login certo → painel, sessão de 480 minutos, cookie invisível ao JavaScript; `Set-Cookie: …; Path=/; Max-Age=28800; HttpOnly; SameSite=Lax; Secure`.
- [x] **Download do CV com sessão**: `GET /api/communications/cv/<id>` → 200, `application/pdf`, `attachment; filename="curriculo.pdf"`, `no-store`, 4 089 447 bytes. O ficheiro gravado pelo navegador em Transferências tinha o **mesmo SHA-256 do PDF enviado** (`f708fa50…990367a`). O ficheiro descarregado foi apagado a seguir.
- [x] Diálogo de confirmação (eliminar pedido, enviar campanha): foco inicial em «Voltar», Tab fica preso no diálogo, Escape fecha e o foco volta ao botão que o abriu. Pré-visualização da campanha, leitor do folheto, galeria, contactos da loja e preferências de privacidade (site público): abrem por teclado, Escape fecha e o foco volta ao botão de origem.
- [x] Campanha só por teclado: rascunho, pré-visualização, «Editar», «Enviar teste» e «Enviar campanha» com confirmação. Na captura: `[TESTE] …` para o endereço de teste e a campanha para o único subscritor confirmado, com ligação de cancelamento. Estado final «Aceite pelo SMTP» (captura local; nada saiu do computador).
- [x] Navegação em 390 × 844 e 320 × 700: sem deslocamento horizontal em todas as secções do painel e nas páginas públicas testadas (depois da correção 6).

**Defeitos encontrados e corrigidos** (cada um com teste observado a falhar antes da correção, e confirmado de novo no navegador):
1. «Marcar como tratado» / «Marcar por ler» nas Candidaturas voltava ao separador Mensagens e o foco caía no `body`. Agora o separador mantém-se, o pedido fica aberto e o foco volta ao botão da mesma linha. O mesmo para «Atualizar» (foco no botão) e para eliminar um pedido ou repetir um envio (foco na mensagem de estado «Pedido eliminado.» / «Envio colocado de novo na fila.»).
2. A mensagem de estado do painel recebia o foco com `preventScroll` e podia ficar fora do ecrã (165 px acima, depois de guardar um rascunho). Agora o navegador desloca a página até ela.
3. As pré-visualizações (newsletter e caixa de saída) não tinham nome acessível; agora `aria-labelledby` aponta para o título.
4. As confirmações em linha do painel (repor loja, folheto, dados) deixavam o foco no `body` ao cancelar ou depois de confirmar; guardar uma loja também. Agora volta ao botão de origem, ao seu equivalente depois de a secção ser desenhada de novo, ou ao conteúdo. Mudar de secção a partir de um botão dentro do conteúdo («Ações rápidas», «Editar») também deixava o foco no `body` no computador.
5. Menus de telemóvel (site e painel): o botão do menu vem depois das opções no HTML, por isso o Tab, depois de abrir o menu, saltava as opções e ia para o conteúdo tapado pelo menu. Agora o foco passa para a primeira opção ao abrir, Escape fecha e devolve o foco ao botão, e o menu fecha quando o foco sai dele (`public/js/menu.js`, partilhado).
6. Folheto do painel a 320 px: as duas datas lado a lado faziam a página ter 374 px (deslocamento horizontal). Abaixo de 400 px ficam uma por linha.
7. Servidor: o limite por hora de envios não contava os envios com entrega por confirmar (`uncertain`), que o servidor SMTP pode ter aceitado. Passam a contar (`server/communications/mail.js`).
8. Servidor E2E (revisão do Adriano): com a porta ocupada, o arranque falhava depois de criar o cluster PostgreSQL, o pool e o SMTP de captura, e o cluster ficava a correr e no disco. Agora cada recurso regista a sua limpeza logo que existe e um erro no arranque desfaz tudo. Dois testes em processo filho (`tests/postgres/e2e-server.test.mjs`): porta ocupada (visto a falhar antes) e paragem normal com `SIGTERM`.

Os testes do navegador usam um DOM mínimo em `tests/helpers/mini-dom.mjs`, sem dependências novas (a instalação de uma biblioteca de DOM foi recusada pela revisão automática e não foi contornada). Um defeito do próprio DOM mínimo escondeu um erro no menu (`NodeList` sem `.find`), apanhado no navegador; o DOM mínimo passou a devolver uma `NodeList` como o navegador e o teste falhou antes de o menu ser corrigido.

**Notas sem correção nesta tarefa:** o aviso de cookies tapa o fundo do menu do painel em telemóvel («Terminar sessão») até ser ocultado; o painel não tem um botão «Nova campanha» (o rascunho ativo é reescrito); o limite por hora é partilhado entre campanhas e mensagens. Não foram testados leitores de ecrã nem um telemóvel físico.

## O que falta para produção

1. Resolver as revisões e integrar os PRs pela ordem existente. **Estado a 12/12/2026:** #11, #12 e #13 aprovados pelo Adriano e integrados em `reescrita/vercel` por merge commit: #11 (`d1ec96a`), #12 (`eb3e303`, aprovado sobre `1517c91` depois de duas rondas de correção da limpeza dos CV, `573cd94` cursor e `1517c91` subdivisão persistida dos grupos falhados) e #13 (`68e6671`). No ramo integrado, `node scripts/test.mjs` passou 281/281 testes Node do servidor, mais as suites do site (saída 0, Node 24.22.3), e `npm run check` validou 47 módulos. O #14 (aprovado sobre `4d71f83`) foi integrado a seguir (`2a76e8d`), porque as correções de teclado e telemóvel estavam só nele. **Migração `0003_cursor_limpeza_cv` aplicada a 12/12/2026, cerca das 00:25 (Europe/Lisbon), com autorização do Tomás:** primeiro as cópias `backup-20261212-dev` e `backup-20261212-preview` (dados e esquema, eliminação automática a 19/12/2026), depois dev e a seguir preview, no SQL Editor de cada ramo, numa transação (dois `ALTER TABLE` mais o registo da versão; resultado `BEGIN`, `ALTER`, `ALTER`, `INSERT 1`, `COMMIT`). Confirmado em cada ramo: `schema_migrations` = `0001_inicial`, `0002_falhas_campanha`, `0003_cursor_limpeza_cv`; `cv_failed_at` `timestamptz` e `cv_retry_size` `smallint`, ambas opcionais; restrição `CHECK (cv_retry_size >= 1 AND cv_retry_size <= 100)`; 0 pedidos com as colunas preenchidas. O `main` não foi tocado. A checklist foi repetida na preview final a 12/12/2026 ([Preview final](#preview-final-de-reescritavercel--12122026)).
2. Preview final: o `Set-Cookie` de um novo login foi confirmado manualmente pelo Tomás (`Max-Age=28800; HttpOnly; SameSite=Lax; Secure`). Para os formulários públicos, o Tomás aceitou a evidência local (12/12/2026). Download do CV, teclado, diálogos, menus, telemóvel, logout e smoke passaram na preview final. O teste SMTP real com receção e SPF/DKIM/DMARC foi verificado na Preview da T13.
3. Executar a Parte D do plano: cópia anterior e migrações no Neon `main`, contas individuais, variáveis exclusivas de Production, revisão por segunda pessoa, PR final, smoke no domínio definitivo e confirmação do cron automático seguinte. Estes passos não foram executados.
4. Para abrir os formulários ao público, concluir identidade/contactos legais e revisão dos fornecedores, aprovar `legal.json` e configurar a disponibilidade. O legal base continua `draft`, `productionApproved: false`; o backend pode ser publicado com os formulários fechados depois dos restantes critérios, mas a abertura pública continua dependente da aprovação legal.

Referências: [plano da migração](../superpowers/plans/2026-12-07-reescrita-backend-vercel.md), [preparação para publicação](../PARA-PUBLICAR.md), [variáveis](VARIAVEIS.md) e [operação](OPERACAO.md).
