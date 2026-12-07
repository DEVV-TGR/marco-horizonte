# Registo de alterações em consolas

Toda a alteração feita à mão numa consola (Vercel, Neon, GitHub, DNS) fica aqui, com data, quem fez, o quê e onde. Nunca se escrevem valores de variáveis, palavras-passe ou tokens: só nomes.

As entradas da Fase 0 e da Parte B (criação do projeto Neon, dos Blob stores, da ligação ao Git, das variáveis na Vercel) são acrescentadas por quem faz o trabalho nas consolas. Pendente da Fase 0: 0.6 (chaves `MH_HASH_KEY`, `MH_NEWSLETTER_KEY`, `CRON_SECRET`).

| Data | Quem | O quê | Onde |
|---|---|---|---|
| 2026-12-07 | Tomás (verificado por Claude) | **0.7** O projeto Vercel `marco-horizonte` já está ligado a `DEVV-TGR/marco-horizonte`; os PRs #1 e #2 têm preview. **0.8** O ramo `reescrita/vercel` existe no GitHub. | Vercel, GitHub |
| 2026-12-07 | Claude (pedido pelo Tomás) | **0.3** Criado o projeto Neon `marco-horizonte` (Neon ID `spring-wind-82885295`) em Storage → Create → Neon: região Frankfurt (`fra1`), plano Free, «Managed Better Auth» e «Realtime» desligados. | Vercel → Storage |
| 2026-12-07 | Claude (pedido pelo Tomás) | **0.3** Ligado ao projeto `marco-horizonte` **só em Production**, sem ramos da base por deploy (Production e Preview desmarcados), prefixo `DATABASE`, Sensitive. Cria `DATABASE_URL` e `DATABASE_URL_UNPOOLED` (ramo `main`) e outras `DATABASE_*` que o código não usa (`DATABASE_PG*`, `DATABASE_POSTGRES_*`, `DATABASE_NEON_*`, `DATABASE_AWS_*`). | Vercel → Storage → marco-horizonte |
| 2026-12-07 | Claude (pedido pelo Tomás) | **0.4** Criados os ramos `preview` e `dev` a partir de `main`, com dados e esquema e Auto-delete **Never** (por omissão vinha «After 1 day»). | Neon → marco-horizonte → Branches |
| 2026-12-07 | Tomás | **0.4** `DATABASE_URL` (com pooler) e `DATABASE_URL_UNPOOLED` do ramo `preview` → ambiente **Preview**, tipo Secret. | Vercel → marco-horizonte → Environment Variables |
| 2026-12-07 | Tomás | **0.4** `DATABASE_URL` (com pooler) e `DATABASE_URL_UNPOOLED` do ramo `dev` → ambiente **Development**, tipo Config (a Vercel não permite Secret em Development). A palavra-passe do `neondb_owner` do ramo `dev` apareceu numa captura de ecrã: repor em Neon → dev → Roles e atualizar as duas variáveis. | Vercel → marco-horizonte → Environment Variables |
| 2026-12-07 | Claude (pedido pelo Tomás) | **0.5** Criados 4 Blob stores em Frankfurt (`fra1`), a partir de Storage da equipa (sem ligação automática): `mh-privado-producao` e `mh-privado-testes` (Private), `mh-publico-producao` e `mh-publico-testes` (Public). | Vercel → Storage |
| 2026-12-07 | Claude (pedido pelo Tomás) | **0.5** Ligados ao projeto `marco-horizonte` com «Add a read-write token»: `*-producao` só em **Production** (Sensitive); `*-testes` em **Preview** e **Development** (sem Sensitive: a Vercel não o permite com Development). Prefixos `MH_BLOB_PRIVADO` e `MH_BLOB_PUBLICO`; cada ligação cria `<prefixo>_READ_WRITE_TOKEN`, `_STORE_ID` e `_WEBHOOK_PUBLIC_KEY` (só o token é usado pelo código). | Vercel → Storage → cada store → Connect Project |
