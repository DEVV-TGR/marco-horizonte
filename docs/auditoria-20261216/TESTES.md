# Comandos, resultados e repetição

## Revalidação de 29/12/2026, com o #38 integrado

Ramo atualizado com `main` em `11907cc`. Execução local com Node 26.5.0 e PostgreSQL descartável. O Node 24, versão do projeto, é o usado pelo CI do PR.

| Comando | Resultado |
|---|---|
| `npm run check` | Saída 0, 51 módulos |
| `npm test` | Saída 0, 365/365 testes de servidor e suites do site aprovadas |
| `npm run test:postgres` | Saída 0, 14/14, sem ignorados (8 anteriores e 6 do #38) |

Não se repetiram os coletores de navegador nem o ensaio de restauro. Os resultados de 16 e 17/12 abaixo, incluindo os 8/8 de PostgreSQL, são anteriores ao #38 e mantêm-se como registo histórico.

## Revalidação de 17/12/2026

A revisão acrescentou [evidência sanitizada](testes.txt) e um [ensaio de restauro reproduzível](restauro.mjs), executado em duas bases descartáveis. Repetir na raiz, com Node 24, `pg_dump`, `pg_restore`, `initdb` e `pg_ctl` no PATH e sem variáveis operacionais: `node docs/auditoria-20261216/restauro.mjs`.

`tests/forms-state.mjs` verifica os campos, CV e botões nos fluxos reais dos módulos, usando o DOM mínimo e adaptação de FormData do Node. As quatro regressões detetam limpar dados ou esconder a ação antes da confirmação. `tests/audit-report.mjs` verifica os critérios dos relatórios; os coletores Chrome e Firefox/WebKit chamam agora `verificar.mjs` e terminam com erro perante overflow, falha de foco, exceções ou HTTP inesperado. Os JSON históricos foram conservados com a sua data; não representam uma nova execução dos coletores. A [verificação na Preview](PREVIEW.md) tem âmbito e limites próprios.

## Ambiente

Node.js 24.21.0, npm 12.1.0, PostgreSQL 16.13 (Homebrew), Chrome 159.0.8154.60, Firefox 162.0 e WebKit 27.2 headless em macOS. O ramo de trabalho é `codex/auditoria-20261216`. A referência inicial do clone era `codex/promocoes-newsletter` em `b6edfe5`, com árvore limpa. A auditoria partiu de `origin/main` local em `67868274e0cd46162f714fa553a76296735895b6`.

A inspeção prévia confirmou que os testes de servidor usam PGlite, PostgreSQL descartável via socket Unix, Blob em memória e transporte de correio controlado. As execuções de teste usaram um ambiente sem as variáveis do projeto. Preservou-se `USER` na execução isolada para o driver PostgreSQL identificar o utilizador do cluster local. O servidor E2E só escuta em loopback. O navegador também foi limitado a recursos locais.

## Linha de base e verificação posterior

| Comando / ambiente | Linha de base | Depois das correções |
|---|---|---|
| `npm run check` / local | Saída 0, 51 módulos | Saída 0, 51 módulos |
| `npm test` / local fora da sandbox de portas | Saída 0, 365 testes de servidor, 18 casos reportados nas suites DOM e scripts de asserções | Saída 0, 365 testes de servidor e 22 casos reportados nas suites DOM, sem casos ignorados nessas suites |
| `npm run test:postgres` / PostgreSQL descartável | Saída 0, 8/8, sem ignorados | Saída 0, 8/8, sem ignorados |
| `npm run e2e:server` / loopback | Arranque funcional; contacto, autenticação e falha de confirmação demonstrados | Arranque em novo cluster; contacto, CV, newsletter, sessão, painel e logout verificados |
| `node --test tests/forms-{response,closed}.mjs` / local | Saída 1, duas regressões falharam na base | As duas passaram; erro HTTP 413 e respostas administrativas cobertos |
| `node --test tests/forms-{response,closed}.mjs tests/panel-focus.mjs` / local | — | Saída 0, 17/17 na versão final |
| `node scripts/smoke.mjs https://marcohorizonte.pt` / produção | Saída 0, 17/17 pedidos GET | Operação de leitura executada sobre a produção existente |
| `curl` GET / produção | Oito páginas, sitemap e robots a 200; rota inexistente a 404; TLS validado | [Evidência](http-producao.txt) |
| `npm audit --json` / registo npm | Saída 0, zero avisos no lockfile | Dependências sem alterações |
| `npm ci --ignore-scripts --no-audit` / pasta descartável | — | Saída 0, 53 pacotes instalados. Scripts de instalação excluídos deste ensaio |
| `pg_dump -Fc` e `pg_restore --exit-on-error` / PostgreSQL descartável | — | Saída 0, seis migrações e um registo sintético restaurados; reaplicação sem alterações |
| `compatibilidade.mjs` / Firefox e WebKit em loopback | — | Saída 0, 54 observações, menu móvel por teclado a 390 px nos dois motores |
| `git diff --check` / local | — | Saída 0 |

Tentativas em sandbox. `npm test` devolveu saída 1 com 355/365 testes de servidor aprovados e erros de abertura de portas. `npm run test:postgres` devolveu saída 1 com oito casos bloqueados pela execução restrita. `npm run e2e:server` devolveu saída 1 quando o PostgreSQL não pôde usar memória partilhada. Uma primeira execução do PostgreSQL fora da sandbox, com ambiente limpo, falhou por falta de `USER`; a repetição acima confirmou o funcionamento. A primeira implementação de MH-01 falhou dois testes de foco do painel porque o cliente HTTP é partilhado. A confirmação textual foi limitada aos formulários públicos, e o mock do painel passou a devolver o `Response.json` correspondente ao contrato real.

Os resultados de SMTP provam receção pelo servidor de captura local. Os testes de concorrência, entrega incerta e falha controlada têm as suas dependências descritas na [matriz](COBERTURA.md). O diagnóstico de rede, TLS e HTTP em produção é pontual.

## Repetir

1. Usar Node 24, npm, `initdb` e `pg_ctl` disponíveis no PATH. Executar na raiz do repositório, com as variáveis operacionais do projeto ausentes.

   ```sh
   npm run check
   npm test
   npm run test:postgres
   ```

2. Arrancar um E2E novo com `npm run e2e:server`. Para evitar conflito de portas, pode usar-se `PORT=3101 npm run e2e:server`. O teste cria pedidos sintéticos e usa o limite normal de pedidos do servidor, pelo que várias execuções requerem instâncias novas. Terminar com SIGINT ou SIGTERM para limpar o cluster descartável.
3. Abrir um perfil Chrome descartável com DevTools em loopback, na porta 9228. Exemplo para macOS.

   ```sh
   MH_AUDIT_CHROME_PROFILE="$(mktemp -d /tmp/mh-audit-chrome.XXXXXX)"
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
     --headless=new --remote-debugging-address=127.0.0.1 --remote-debugging-port=9228 \
     --user-data-dir="$MH_AUDIT_CHROME_PROFILE" --disable-background-networking \
     --disable-component-update --disable-sync --no-first-run \
     '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost' about:blank
   ```

4. Num terceiro terminal, executar o verificador. `PORT` deve ter o mesmo valor do servidor. `MH_AUDIT_EXTRA=1` ativa secções do painel, download e tratamento da candidatura, e teclado. `MH_AUDIT_SCREENSHOTS` é facultativo e aponta para uma pasta existente.

   ```sh
   PORT=3100 MH_AUDIT_EXTRA=1 node docs/auditoria-20261216/navegador.mjs
   ```

5. Para o controlo HTTP de produção, executar `node scripts/smoke.mjs https://marcohorizonte.pt` num ambiente sem token de bypass. O script segue o contrato do projeto para pedidos de leitura sem sessão.

6. Para repetir Firefox e WebKit com uma instalação descartável do Playwright, manter o E2E a escutar na porta escolhida.

   ```sh
   MH_AUDIT_BROWSERS="$(mktemp -d /tmp/mh-audit-browsers.XXXXXX)"
   npm install --prefix "$MH_AUDIT_BROWSERS" --no-audit --ignore-scripts playwright
   export PLAYWRIGHT_BROWSERS_PATH="$MH_AUDIT_BROWSERS/browsers"
   "$MH_AUDIT_BROWSERS/node_modules/.bin/playwright" install firefox webkit
   PORT=3100 node docs/auditoria-20261216/compatibilidade.mjs "$MH_AUDIT_BROWSERS/node_modules/playwright/index.mjs"
   ```

## Desempenho de laboratório

Chrome a 390 × 844 com rede emulada de 150 ms de latência, 200 kB/s de download, 90 kB/s de upload, CPU ×4 e recursos externos bloqueados. Dois carregamentos com cache limpa e um carregamento subsequente apresentaram LCP de 3,22 a 3,59 s e CLS 0 até cerca de um segundo após a primeira observação de LCP. A ordem das três amostras e os valores individuais constam do JSON. A medição do layout pós-scroll a 390 × 844 registou 49 pedidos locais e cerca de 1,27 MB transferidos na capa. Estes resultados dependem do estado da cache e dos recursos permitidos. Não houve recolha de INP nem métricas de visitantes reais. O ensaio de laboratório usou Chrome iniciado por Playwright depois de uma sessão CDP prolongada ter ficado sem resultado.
