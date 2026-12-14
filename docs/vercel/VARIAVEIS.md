# Variáveis de ambiente

Só nomes: os valores nunca são escritos no repositório. As marcadas com † são criadas como **Sensitive** na Vercel. A função valida tudo no arranque; se algo falta ou é inválido, a API responde 503 «Serviço em configuração. Tente mais tarde.» e o registo mostra apenas o nome da variável.

Em Development a Vercel não permite marcar variáveis como Sensitive; os valores continuam privados e não são colocados no Git. As credenciais de produção não são descarregadas para o portátil.

## Por ambiente

| Variável | Production | Preview | Development (local) |
|---|---|---|---|
| `MH_ENV` | `production` | `preview` | `development` |
| `MH_SITE_URL` | `https://marcohorizonte.pt` | não definir (usa `https://$VERCEL_BRANCH_URL`) | `http://localhost:3000` |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` † | ramo `main` (integração Neon) | ramo `preview` (manual) | ramo `dev` (manual) |
| `MH_BLOB_PRIVADO_READ_WRITE_TOKEN` † | `mh-privado-producao` | `mh-privado-testes` | `mh-privado-testes` |
| `MH_BLOB_PUBLICO_READ_WRITE_TOKEN` † | `mh-publico-producao` | `mh-publico-testes` | `mh-publico-testes` |
| `MH_HASH_KEY` † | 64 hex, exclusivo | 64 hex, exclusivo | 64 hex |
| `MH_NEWSLETTER_KEY` † | 64 hex, exclusivo, **nunca rodar** | 64 hex, exclusivo | 64 hex |
| `CRON_SECRET` † | pelo menos 32 caracteres aleatórios | não definir | não definir |
| `MH_MAIL_MODE` | `smtp` | `local` (`smtp` só no teste da Tarefa 13) | `local` |
| `MH_SMTP_HOST` / `MH_SMTP_PORT` / `MH_SMTP_SECURITY` | `servidor.equiregis.eu` / `465` / `ssl` | iguais, quando em teste | não definir |
| `MH_SMTP_USER` / `MH_SMTP_PASSWORD` † | caixa de suporte (a palavra-passe escreve-se diretamente na Vercel) | iguais, quando em teste | não definir |
| `MH_MAIL_FROM` | `Marco Horizonte <suporte@marcohorizonte.pt>` (caixa **só de envio**: não recebe) | igual | não definir |
| `MH_SMTP_HOURLY_LIMIT` | o limite indicado pela Equiregis (omissão `100`) | igual | não definir |
| `MH_MESSAGES_EMAIL` / `MH_CAREERS_EMAIL` / `MH_TEST_EMAIL` | `geral@marcohorizonte.pt` (os dois primeiros, desde 14/12/2026) | endereços internos da DevPlus | não definir |
| `MH_REPLY_TO` | `geral@marcohorizonte.pt` (Reply-To dos e-mails sem visitante; a mensagem de contacto responde ao visitante) | não definir | não definir |
| `MH_OPERATOR_NAME` / `MH_OPERATOR_ADDRESS` / `MH_PRIVACY_EMAIL` | dados da empresa; `MH_PRIVACY_EMAIL` = `geral@marcohorizonte.pt` | valores de teste | valores de teste |
| `MH_LEGAL_READY` | `1` desde 14/12/2026 (era `0` até à aprovação legal) | `1` | `1` |

## Regras de validação (`server/config.js`)

- `MH_ENV` é obrigatória e tem de ser `production`, `preview` ou `development`.
- `DATABASE_URL` (URL com *pooler*) é obrigatória em **todos** os ambientes; sem ela a API responde 503. `DATABASE_URL_UNPOOLED` só é lida pelo `scripts/db-migrate.mjs`, nunca pela função.
- `MH_HASH_KEY` e `MH_NEWSLETTER_KEY` são obrigatórias em **todos** os ambientes, com exatamente 64 caracteres hexadecimais. Não existem valores de demonstração.
- `CRON_SECRET` só é obrigatória em produção, com pelo menos 32 caracteres; um valor mais curto dá 503 (falha fechada).
- Produção: `MH_SITE_URL` é obrigatória e tem de ser uma origem `https://…`; é a única origem aceite em pedidos.
- Preview: `MH_SITE_URL` é opcional; sem ela usa-se `https://$VERCEL_BRANCH_URL`. As origens aceites são `MH_SITE_URL` (se existir), `https://$VERCEL_BRANCH_URL` e `https://$VERCEL_URL`.
- Development: `MH_SITE_URL` por omissão `http://localhost:3000`.
- `MH_LEGAL_READY=1` abre a parte legal dos formulários; qualquer outro valor mantém-na fechada.
- Correio: `MH_MAIL_MODE` é `local` (omissão) ou `smtp`; `MH_SMTP_SECURITY` é `ssl` (omissão) ou `starttls`; `MH_SMTP_PORT` omite-se para 465 (`ssl`) ou 587 (`starttls`); `MH_SMTP_HOURLY_LIMIT` é um inteiro positivo (omissão 100). Anfitrião, utilizador, palavra-passe e destinos em falta não são erro de configuração: as tarefas de correio decidem se o envio está disponível.

## Histórico: variáveis removidas com o servidor anterior

`MH_SECURE_COOKIE`, `MH_ACCOUNTS_FILE`, `MH_CONTENT_MODE`, `MH_DATA_DIR`, `MH_ADMIN_USERNAME`, `MH_ADMIN_PASSWORD`, `MH_ADMIN_EMAIL`, `MH_LOG_REQUESTS`, `PORT`. Não são lidas pelo backend atual. `npm run dev` lança apenas a função da Vercel, com as variáveis Development. Não existe servidor alternativo ou conta de demonstração configurada por estas variáveis.
