# E-mails em HTML (modelo B+C) · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Todos os e-mails saem em `multipart/alternative`: o texto de hoje, sem mudanças, mais HTML no modelo B+C.

**Architecture:** Um módulo novo, `server/communications/template.js`, desenha o HTML a partir de um objeto de peças (`content`). `compose()` junta o HTML ao texto quando recebe `html`. Quem põe e-mails em fila (campanhas, newsletter, formulários) passa as peças ao lado do `body` de texto, que fica igual.

**Tech Stack:** Node 24 (ESM), MailComposer do nodemailer, `node:test`, PGlite nos testes.

**Spec:** `docs/superpowers/specs/2026-12-13-emails-html-design.md` · maqueta: `docs/superpowers/mockups/2026-12-13-emails-modelos.html` (função `modelC(e, { band: true })` = B+C).

## Global Constraints

- A parte `text/plain` de cada e-mail fica **byte a byte igual** à de hoje (os testes atuais de texto não mudam).
- Imagens por URL absoluto: `${config.siteUrl}/assets/email/<ficheiro>`; nunca CID.
- Todo o texto que entra no HTML passa por `escapeHtml`; nenhum HTML vindo do painel ou de visitantes.
- Em `href` só `https:`, `http:` e `mailto:`; qualquer outro esquema lança `TypeError`.
- Rodapé HTML com `identity(config)` em todos os e-mails; ligação «Cancelar subscrição» nas campanhas reais e nas boas-vindas.
- Largura máxima 600 px, tabelas, CSS em linha; `<style>` só para o telemóvel (`max-width:620px`) e o modo escuro (`prefers-color-scheme: dark`).
- Cores: faixa `#1c3a7a` (igual ao fundo do logo), linha `#d3672e` (5 px), botão `#b84a16` com texto branco, texto `#142b59`, fundo `#f8f5ee`, rodapé `#173c72`.
- Não tocar em `server/maintenance.js` nem em `vercel.json` (PR #17).
- Commits com o autor `Tomás Sobral <tomasfsobra@gmail.com>`; mensagens em português.

## Review Focus

- Texto da campanha com `<`, `>`, `&`, `"` e linhas em branco seguidas → aparece literal, com parágrafos certos (teste na Tarefa 1).
- Assunto ou nome do visitante com `</title>` ou `"` → escapado no `<title>` e nos atributos `alt` (Tarefa 1).
- Mensagens antigas de uma só parte ainda na caixa de saída local → `readText` continua a lê-las (Tarefa 2).
- Texto com acentos e linhas longas no HTML → MailComposer codifica em quoted-printable ou base64 e `readText`/`parseMail` devolvem UTF-8 certo (Tarefa 2).
- Campanha sem folheto → sem botão no HTML, e o texto sem a linha do folheto, como hoje (Tarefa 3).

---

### Task 1: Imagens estáveis e `renderHtml`

**Files:**
- Create: `public/assets/email/logo-marco-horizonte-466.png` (cópia de `public/assets/logo-marco-horizonte-466.png`)
- Create: `public/assets/email/frescos-campanha-1024.jpg` (cópia de `public/assets/frescos-campanha-v3-1024.jpg`)
- Create: `public/assets/email/panorama-frescos-1024.jpg` (cópia de `public/assets/panorama-frescos-v4-1024.jpg`)
- Create: `public/assets/email/LEIA-ME.md` (uma linha: estes nomes não mudam, os e-mails antigos dependem deles)
- Create: `server/communications/template.js`
- Test: `tests/server/template.test.mjs`

**Interfaces:**
- Consumes: `identity(config)` de `mail.js`; `config.siteUrl`.
- Produces:
  - `escapeHtml(value: string) → string` (escapa `& < > " '`).
  - `renderHtml(config, content) → string` (documento HTML completo, começa por `<!DOCTYPE html>`).
  - `content`: `{ subject: string, preheader?: string, eyebrow?: string, title: string, body?: string, details?: Array<[label, value, href?]>, message?: string, button?: { label, url }, after?: string, fallback?: string, hint?: string, footer?: { note: string, link?: { label, url } }, hero?: 'campaign' | 'banner', compact?: boolean }`.
  - Imagens: logo `assets/email/logo-marco-horizonte-466.png` (220 px; 170 px com `compact`), `hero: 'campaign'` → `frescos-campanha-1024.jpg` com alt «Saco de compras Marco Horizonte com fruta, legumes e pão», `hero: 'banner'` → `panorama-frescos-1024.jpg` com alt vazio.

- [ ] **Step 1: Copiar as três imagens e escrever o LEIA-ME.**

- [ ] **Step 2: Escrever os testes que falham** (`tests/server/template.test.mjs`, config de `loadConfig(devEnv)` com `MH_OPERATOR_*` como em `mail.test.mjs`):
  - `escapeHtml` → `escapeHtml('<a href="x">&\'') === '&lt;a href=&quot;x&quot;&gt;&amp;&#39;'`.
  - `renderHtml escapa o texto e faz parágrafos`: `body: 'Olá <script>alert(1)</script>\n\nPão & leite\nlinha dois'` → contém `<script>` zero vezes fora do `<style>`/estrutura (verificar `!html.includes('<script>')`), contém `&lt;script&gt;alert(1)&lt;/script&gt;`, contém `Pão &amp; leite<br>linha dois`, e há um `<p` para cada parágrafo.
  - `o título e o assunto são escapados`: `subject: 'A </title> "B"'` → `<title>A &lt;/title&gt; &quot;B&quot;</title>`.
  - `imagens por URL absoluto do site`: contém `src="${config.siteUrl}/assets/email/logo-marco-horizonte-466.png"` e `alt="Marco Horizonte"`; com `hero: 'campaign'` contém `frescos-campanha-1024.jpg`; sem `hero`, nenhuma fotografia.
  - `botão, ligação de recurso e rodapé`: `button: { label: 'Confirmar inscrição', url: 'https://x.test/a?b=1&c=2' }` → `href="https://x.test/a?b=1&amp;c=2"`; `footer.link` aparece como `<a href=…>Cancelar subscrição</a>`; o HTML contém as três linhas de `identity(config)` escapadas (`Operador de teste, Lda.`, `Rua de Teste, 1`, `Privacidade: privacidade@example.test`).
  - `detalhes e mensagem`: `details: [['E-mail', 'a@b.pt', 'mailto:a@b.pt']]` → `href="mailto:a@b.pt"`; `message` com `&` aparece escapado dentro da caixa.
  - `esquemas perigosos são recusados`: `assert.throws(() => renderHtml(config, { subject: 's', title: 't', button: { label: 'x', url: 'javascript:alert(1)' } }), TypeError)`; o mesmo para `details` com `'data:text/html,x'`.
  - `modo escuro e telemóvel`: contém `prefers-color-scheme: dark`, `max-width:620px` e `<meta name="color-scheme" content="light dark">`.

- [ ] **Step 3: Correr e ver falhar.** Run: `node --test tests/server/template.test.mjs` · Expected: FAIL (módulo não existe).

- [ ] **Step 4: Implementar `template.js`** portando `modelC(e, { band: true })`, `content()`, `footerLines()`, `paras()`, `button()`, `detailsTable()`, `messageBox()`, `preheader()` e `logo()` da maqueta, trocando `ASSETS` por `${config.siteUrl}/assets/email/`, o `OP` por `identity(config)` (linhas separadas por `\n`, cada uma escapada, juntas com `<br>`), e a faixa `strip` («Frescos todos os dias» …) só com `hero: 'campaign'`. `eyebrow` passa a vir do `content` (sem os testes de igualdade da maqueta). URLs passam por `safeUrl(url)` antes de `escapeHtml`.

- [ ] **Step 5: Correr e ver passar.** Run: `node --test tests/server/template.test.mjs` · Expected: PASS.

- [ ] **Step 6: Commit** — `git add public/assets/email server/communications/template.js tests/server/template.test.mjs && git commit -m "feat(email): modelo HTML B+C e imagens estáveis para os e-mails"`.

### Task 2: MIME com duas partes e leitura do texto

**Files:**
- Modify: `server/communications/mail.js` (`compose`, `enqueue`, `readText`)
- Modify: `tests/server/helpers/mail.mjs` (`parseMail` lê multipart)
- Modify: `tests/server/mail.test.mjs`, `tests/server/campaigns.test.mjs` (teste de `readText`)

**Interfaces:**
- Consumes: `renderHtml(config, content)` da Tarefa 1.
- Produces:
  - `compose(config, { id, recipient, subject, body, html = null, replyTo, date }) → Promise<Buffer>`; com `html`, MailComposer recebe `text` (igual a hoje) e `html: renderHtml(config, { subject, ...html })`.
  - `enqueue(tx, deps, { recipient, subject, body, html = null, campaignId, subscriberId, submissionId })` passa `html` a `compose`.
  - `readText(mime) → string` lê a parte `text/plain` de um multipart (qualquer nível) ou o corpo de uma só parte.
  - `parseMail(mime) → { headers, text, html }` (`html` é `null` sem parte HTML).

- [ ] **Step 1: Atualizar `parseMail`** para, com `content-type: multipart/*; boundary=…`, partir pelo boundary e descodificar cada parte com a lógica atual; `text` = parte `text/plain`, `html` = parte `text/html`; `headers` continuam a ser os da mensagem. Atualizar o comentário do topo.

- [ ] **Step 2: Escrever os testes que falham** em `mail.test.mjs`:
  - `com html, o MIME é multipart/alternative com texto e HTML`: `enqueue(..., { body: 'Olá,\nlinha dois', html: { title: 'Olá', body: 'Olá,\nlinha dois' } })` → `headers['content-type']` casa `/multipart\/alternative/`; `text` igual ao do teste atual (com o rodapé do operador); `html` começa por `<!DOCTYPE html>` e contém `Operador de teste, Lda.`.
  - `readText lê a parte de texto de um multipart`: `readText(row.mime) === parseMail(row.mime).text`.
  - `HTML com acentos e linhas longas sobrevive à codificação`: `html.body` com `'Pão de centeio ' + 'á'.repeat(300)` → `parseMail(...).html` contém essa sequência escapada intacta.
  - `sem html, continua uma só parte text/plain`: o teste atual da linha 44 mantém-se para este caso (mudar o nome para o dizer).

- [ ] **Step 3: Correr e ver falhar.** Run: `node --test tests/server/mail.test.mjs` · Expected: FAIL nos testes novos.

- [ ] **Step 4: Implementar** `html` em `compose`/`enqueue` e o multipart em `readText` (cabeçalho `content-type` com `boundary="…"` ou sem aspas; procura recursiva da primeira parte `text/plain`; partes sem `content-type` contam como `text/plain`). Atualizar o JSDoc de `compose` e de `readText`.

- [ ] **Step 5: Correr toda a suíte.** Run: `npm test` · Expected: PASS (os testes antigos usam `parseMail(...).text`, que continua igual).

- [ ] **Step 6: Commit** — `git commit -m "feat(email): MIME multipart/alternative e readText do multipart"`.

### Task 3: Cada e-mail com o seu HTML

**Files:**
- Modify: `server/communications/campaigns.js` (`sendCampaign`)
- Modify: `server/communications/newsletter.js` (`subscribe`, `confirm`)
- Modify: `server/communications/forms.js` (`notification` devolve também `html`; o `enqueue` da linha 136 passa-o)
- Modify: `docs/COMUNICACOES.md` (parágrafo curto: e-mails em texto + HTML; imagens em `public/assets/email/`, nomes estáveis; nas previews protegidas as imagens não carregam no Gmail)
- Test: `tests/server/campaigns.test.mjs`, `tests/server/newsletter.test.mjs`, `tests/server/forms.test.mjs`

**Interfaces:**
- Consumes: `enqueue(..., { html })` da Tarefa 2; `parseMail(...).html`.
- Produces: `notification(kind, fields) → { subject, body, html }`.

Peças de cada e-mail (os textos vêm dos `body` atuais; nada de texto novo além destes rótulos):

| E-mail | `eyebrow` | `title` | `body` | `button` | outros |
|---|---|---|---|---|---|
| Campanha | `Esta semana nas nossas lojas` | assunto (sem `[TESTE] `) | `campaign.body` | `Ver o folheto` → `${siteUrl}/#folheto`, só com `flyer` | `hero: 'campaign'`, `preheader`: primeiros 100 caracteres do corpo; `footer`: real → nota `Recebe esta mensagem porque confirmou a inscrição.` + `Cancelar subscrição`; teste → nota `Mensagem de teste.` sem ligação |
| Confirmar inscrição | — | `Confirme a sua inscrição` | `Pediu para receber as novidades e o folheto.\n\nConfirme a inscrição nas próximas 24 horas:` | `Confirmar inscrição` → link de confirmação | `after`: frase «Se não fez este pedido…» atual; `fallback`: o mesmo link; `hero: 'banner'` |
| Boas-vindas | — | `Bem-vindo ao nosso horizonte` | `A sua inscrição está confirmada.` | — | `footer`: nota `Pode cancelar a qualquer momento.` + `Cancelar subscrição`; `hero: 'banner'` |
| Aviso: mensagem | `Aviso do site` | `Nova mensagem: <categoria>` | — | — | `compact`; `details`: Nome, E-mail (`mailto:`), Telefone, Lojas, Referência; `message`; `hint`: `Para responder a esta pessoa, basta responder a este e-mail.` |
| Aviso: candidatura | `Aviso do site` | `Nova candidatura` | `Foi registada uma candidatura. Consulte-a na área de gestão.` | `Abrir a área de gestão` → `${siteUrl}/login/` | `compact`; `details`: Referência |

- [ ] **Step 1: Escrever os testes que falham:**
  - `campaigns.test.mjs` · `a campanha real leva HTML com fotografia, folheto e cancelar`: campanha com `flyer: true` e corpo `'Promoção <b>já</b> & mais'` → `html` contém `frescos-campanha-1024.jpg`, `Promoção &lt;b&gt;já&lt;/b&gt; &amp; mais`, `/#folheto`, e o mesmo URL de cancelamento que o texto (comparar `linkToken(text,'unsubscribe')` com o token no `href`); `text` igual ao de hoje.
  - `campaigns.test.mjs` · `campanha sem folheto não tem botão; o teste diz Mensagem de teste.`: `!html.includes('/#folheto')`; envio de teste → `html` contém `Mensagem de teste.` e não contém `Cancelar subscrição`.
  - `newsletter.test.mjs` · `confirmação e boas-vindas em HTML`: o `href` do botão e o `fallback` levam o mesmo token que `linkToken(text,'confirm')`; boas-vindas contém o `href` de cancelamento com o token de `linkToken(text,'unsubscribe')`.
  - `forms.test.mjs`: o `deepEqual` da linha 196 passa a comparar `{ subject, body }` (sem `html`); teste novo `notification devolve HTML escapado`: `message: 'Olá <script>x</script> & adeus'` → `html` com `&lt;script&gt;x&lt;/script&gt; &amp; adeus`, `mailto:ana@example.test`, sem fotografia; candidatura → `Nova candidatura` e `/login/`.

- [ ] **Step 2: Correr e ver falhar.** Run: `node --test tests/server/campaigns.test.mjs tests/server/newsletter.test.mjs tests/server/forms.test.mjs` · Expected: FAIL nos testes novos.

- [ ] **Step 3: Implementar** as peças da tabela nos três ficheiros (o `body` de texto de cada um fica como está; em `forms.js` o `html` sai de `notification` e é passado a `enqueue`).

- [ ] **Step 4: Correr tudo.** Run: `npm test && npm run check` · Expected: PASS e «módulos JavaScript: sintaxe válida».

- [ ] **Step 5: Atualizar `docs/COMUNICACOES.md` e fazer commit** — `git commit -m "feat(email): HTML nas campanhas, na newsletter e nos avisos"`.

### Task 4: Verificar e abrir o PR

- [ ] **Step 1:** Gerar os 5 e-mails com `compose` num script no scratchpad, gravar o HTML e abri-los no browser (computador e telemóvel); comparar com a coluna B+C da maqueta.
- [ ] **Step 2:** Commit da especificação, do plano e da maqueta (`docs/superpowers/`).
- [ ] **Step 3:** Push do ramo e PR para a `main` com corpo detalhado (o que muda, porquê URL e não CID, testes, como verificar, o que fica de fora).
- [ ] **Step 4:** Na preview da Vercel: a caixa de saída local do painel mostra o texto (pré-visualização) e o `.eml` descarregado abre com o HTML. Nenhum envio real sem o sim do Tomás.
