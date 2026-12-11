# Tarefa 13 — verificação ponta a ponta

## Estado da verificação de 11/12/2026

**Ainda não autoriza produção.** O teste de e-mail está concluído: aceitação SMTP, receção na caixa de entrada e SPF/DKIM/DMARC aprovados. Faltam alguns percursos completos no navegador e a repetição no ramo de integração.

- Preview verificada: https://marco-horizonte-c9vnssx7y-dev-plus1.vercel.app
- Deployment: `dpl_GgH78b7ttwKSKzfXhbSDndzmeAmL`, pronto, região `fra1`.
- Código da preview: `68147bcaf5b2b2076ffa2ed2b5e89bca58adebca`, ramo `codex/t12-remover-python`, PR #13 (Tarefa 12).
- Os PRs #11, #12 e #13 ainda estavam abertos. Os #11 e #12 tinham `CHANGES_REQUESTED`; isso exige nova aprovação, mas não prova que os problemas assinalados continuem no código atual.
- Verificação por automação, com sessão de teste disponibilizada pelo Tomás. Na primeira passagem, sem envio real de correio; no ensaio SMTP posterior, uma única mensagem interna expressamente autorizada. Sem dados de visitantes ou alterações em produção.

A preview da Tarefa 12 contém o trabalho acumulado. **Não é a preview final de `reescrita/vercel`** pedida pelo plano. Repetir os controlos depois da integração dos PRs aprovados.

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
- [ ] Validação de oito horas no ambiente publicado: o prazo está coberto nos testes de cookie/expiração e o endpoint devolveu `expiresAt`; não se esperou oito horas nem se inspecionou o `Set-Cookie` de um novo login na preview.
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
- [ ] Descarregar o CV com sessão e confirmar o conteúdo recebido: a ferramenta do navegador falhou durante a espera do download; não há evidência suficiente para aprovar este passo. O pedido sintético foi depois eliminado para verificar a remoção no Blob.
- [x] Newsletter: inscrição sintética via API; confirmação aberta pela mensagem local no painel; «Inscrição confirmada. Bem-vindo ao nosso horizonte!» e estado «Confirmado» no painel; cancelamento pela ligação de boas-vindas e «Subscrição cancelada. Deixará de receber a newsletter.».
- [x] Campanha sintética: guardar rascunho, «Enviar teste» e «Simular envio». Confirmadas «Teste criado na caixa de saída local», «1 mensagem criada para teste local» e estado «Teste local».
- [ ] Submissão dos formulários públicos de mensagens, candidaturas e newsletter no navegador, incluindo a recusa do CV no frontend, num ambiente de teste em que o envio esteja disponível. Não forçar botões desativados nem alterar flags em produção para obter uma aprovação.

Limpeza: loja e folheto repostos; mensagem e candidatura desta execução eliminadas; newsletter sintética cancelada; sessão terminada. A campanha e as mensagens locais da newsletter permanecem como evidência de teste, sujeitas à retenção existente. Não foram eliminados registos de ensaios anteriores.

## Computador, telemóvel e teclado

- [x] Computador: edição/reposição de loja, folheto, consultas e eliminação de pedidos, campanhas, confirmação e cancelamento de newsletter.
- [x] Contactos e candidatura em viewport 390 × 844: largura do documento igual a 390 px, sem overflow horizontal; envio indisponível em modo local, como previsto.
- [x] Página inicial em viewport 320 × 740: largura do documento igual a 320 px; conferida visualmente após carregamento. O viewport temporário foi reposto.
- [x] Escape fecha o leitor de PDF.
- [ ] Percurso completo só por teclado, foco nos diálogos e navegação móvel do painel/formulários; não extrapolar a partir do teste de Escape.
- [ ] Telemóvel físico e tecnologia de apoio: não verificados.

## Verificações locais

- Suite completa (`node scripts/test.mjs`, o comando de `npm test`): **285/285 testes Node do servidor aprovados**, além das suites do site, saída 0, em **Node 24.22.3** incluído na app. A execução anterior em Node 26.5.0 também passou antes das duas correções finais.
- `npm run check`: **47 módulos válidos**, saída 0; `node --check scripts/smoke.mjs` e `git diff --check` também passaram.
- `npm run test:postgres`: **4/4 aprovados**, saída 0, repetidos com Node 24.22.3, cluster PostgreSQL local descartável; sem acesso ao Neon.
- Os sete testes do smoke cobrem leitura por HTTP local real, SSO sem seguir redirecionamentos, JSON/cabeçalhos/saúde inválidos, painel exposto, validação da origem, bypass sem exposição nos resultados, segredo malformado em erros de transporte e recusa de 401 com HTML ou corpo privado.
- O primeiro ensaio no sandbox teve duas falhas por `listen EPERM`; o PostgreSQL também foi bloqueado por memória partilhada. As execuções com as permissões locais necessárias passaram; esses bloqueios não foram contados como defeitos do produto.
- O `npm exec` disponível manteve Node 26, apesar da seleção de `node@24`; essas tentativas não contam como prova de Node 24. A execução final usou explicitamente `/Applications/ChatGPT.app/Contents/Resources/node`, cuja versão foi confirmada como 24.22.3. Sintaxe e PostgreSQL também foram repetidos com esse binário.

A revisão independente encontrou dois problemas importantes no script, corrigidos com testes observados a falhar antes da correção e a passar depois: erros de transporte podiam incluir um segredo malformado; 401 de plataforma podia contar como bloqueio válido. O smoke corrigido voltou a passar 17/17 na preview, com nova credencial temporária revogada no fim. A revisão não repetiu as operações remotas; essa evidência pertence à execução descrita acima.

Dois pontos menores do script ficam para melhoria posterior: tornar exatas as comparações de MIME/diretivas de cache (as expressões atuais aceitam correspondências parciais) e acrescentar a asserção explícita de ausência de `Cookie` depois de um `Set-Cookie`. A implementação usa fetch sem cookie jar, mas este segundo comportamento ainda não tem um teste específico. Estes pontos não fecham nenhum passo pendente do produto.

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

## O que falta para produção

1. Resolver as revisões e integrar os PRs #11–#13 pela ordem existente; integrar a entrega da T13 quando revista. Repetir a checklist na preview final de `reescrita/vercel`.
2. Fechar os passos pendentes acima: verificação do cookie de oito horas no ambiente publicado, download autenticado do CV, percursos completos dos formulários e teclado. O novo login e o teste SMTP real com receção/SPF/DKIM estão verificados na Preview da T13.
3. Executar a Parte D do plano: cópia anterior e migrações no Neon `main`, contas individuais, variáveis exclusivas de Production, revisão por segunda pessoa, PR final, smoke no domínio definitivo e confirmação do cron automático seguinte. Estes passos não foram executados.
4. Para abrir os formulários ao público, concluir identidade/contactos legais e revisão dos fornecedores, aprovar `legal.json` e configurar a disponibilidade. O legal base continua `draft`, `productionApproved: false`; o backend pode ser publicado com os formulários fechados depois dos restantes critérios, mas a abertura pública continua dependente da aprovação legal.

Referências: [plano da migração](../superpowers/plans/2026-12-07-reescrita-backend-vercel.md), [preparação para publicação](../PARA-PUBLICAR.md), [variáveis](VARIAVEIS.md) e [operação](OPERACAO.md).
