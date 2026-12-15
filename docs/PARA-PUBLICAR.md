# Preparação para publicação do Marco Horizonte

> **Estado a 15/12/2026:** o site está publicado desde 12/12 e lançado desde 14/12 (formulários abertos, sem `noindex` nas páginas públicas). As secções «Fechar a migração», «Passagem a produção» e «Abrir os formulários» já foram cumpridas e ficam como registo; o que se fez está em [REGISTO.md](vercel/REGISTO.md).

A reescrita usa Node.js 24 na Vercel, Postgres no Neon e Vercel Blob. A produção continua no `main`; a migração só chega ao domínio público através do PR final `reescrita/vercel → main`, depois das revisões e da Tarefa 13.

## Fechar a migração antes de publicar

- Integrar por ordem os PRs aprovados em `reescrita/vercel`. Os PRs empilhados seguintes passam a ter esse ramo como base depois da integração dos anteriores.
- Concluir a Tarefa 13 no ramo de integração: verificações HTTP, login/logout, editar/repor loja, folheto, mensagens, CV de 3,9 MB e recusa de 4,1 MB, newsletter, campanhas, eliminação de CV e percursos móveis/teclado.
- Testar SMTP real na Preview para o endereço interno autorizado, confirmar receção e SPF/DKIM e repor `MH_MAIL_MODE=local`. Não usar uma campanha real nem dados de visitantes nesta verificação.
- Confirmar `npm test`, `npm run check`, `npm run test:postgres` e a checklist manual da Tarefa 13.

O [plano da migração](superpowers/plans/2026-12-07-reescrita-backend-vercel.md) contém a checklist da Tarefa 13 e a Parte D da passagem a produção. Não marcar essas etapas como concluídas só por os testes locais passarem.

Os [resultados da verificação de 11/12/2026](vercel/VERIFICACAO.md) registam os percursos aprovados e os passos ainda pendentes. A verificação foi feita na preview acumulada da Tarefa 12; a Tarefa 13 continua por fechar na preview final do ramo de integração.

## Preparar dados, acessos e fornecedores

- Confirmar as nove lojas, horários/feriados, moradas, contactos, serviços e imagens. Publicar apenas um folheto aprovado, com datas e lojas abrangidas.
- Completar a entidade responsável pelo site e as entidades de cada loja, os contactos de privacidade e atendimento, os registos de reclamação e a informação de arbitragem. Rever as condições de trocas e os direitos de utilização das imagens antes de as anunciar.
- Atualizar e rever `conteudo/base/legal.json` e as políticas com os dados reais e os fornecedores: Vercel, Neon, SMTP/caixas de correio, mapas/geocodificação e manutenção, incluindo países, contratos e conservação. Alterar flags não substitui a revisão humana.
- Definir caixas autorizadas para mensagens/candidaturas e `MH_TEST_EMAIL`; confirmar o remetente e o limite SMTP por hora com a Equiregis. Configurar as variáveis na Vercel, sem valores em Git, logs ou documentos.
- Criar uma conta por pessoa autorizada para o painel. Todas as contas têm acesso ao conteúdo, pedidos e CV; não existe separação de permissões por função. Não atribuir acesso parcial presumindo que essa separação existe.
- Designar responsáveis por horários/folhetos, pedidos, falhas de envio, revogação de acessos, cópias e incidentes.

Ver [dados a pedir à empresa](DADOS-A-PEDIR-EMPRESA.md), [comunicações](COMUNICACOES.md) e o enquadramento já registado em [ENQUADRAMENTO-LEGAL.md](ENQUADRAMENTO-LEGAL.md).

## Passagem a produção

1. Rever o PR final e o plano de reversão com uma segunda pessoa; confirmar a origem HTTPS e o domínio na Vercel.
2. Criar uma cópia do ramo `main` do Neon e aplicar manualmente as migrações versionadas, incluindo `0002_falhas_campanha`, conforme [DADOS.md](vercel/DADOS.md). Nunca migrar no build nem descarregar credenciais de produção para o portátil.
3. Criar as contas reais com `scripts/conta.mjs` e SQL Editor do Neon. Cada pessoa recebe a sua palavra-passe por canal seguro, sem palavras-passe em mensagens públicas ou e-mails em claro.
4. Rever as variáveis de Production em [VARIAVEIS.md](vercel/VARIAVEIS.md): base `main`, stores de produção, chaves exclusivas, origem HTTPS, SMTP, destinos e `CRON_SECRET`. Manter `MH_LEGAL_READY=0` enquanto faltar aprovação legal.
5. Integrar o PR final, acompanhar o deploy e executar a verificação HTTP e os percursos privados previstos na Parte D. Confirmar também um envio interno de teste de campanha.
6. Confirmar a execução do cron na consola Vercel e o resultado da execução automática seguinte. As previews não executam o cron horário.
7. Registar aplicação de migrações, contas, configuração e resultados em [REGISTO.md](vercel/REGISTO.md).

O cron executa retenção antes do envio e retoma a fila pendente; não precisa de processo sempre ligado ou disco privado local. Os dados ficam no Neon e os ficheiros nos stores próprios do projeto. [Operação](vercel/OPERACAO.md) cobre cópias, recuperação e limites do Blob.

## Abrir os formulários ao público

A publicação do backend e a abertura dos formulários são decisões distintas. Só depois de concluir a revisão legal: aprovar o documento público (`status: "approved"`, `productionApproved: true`), configurar `MH_LEGAL_READY=1`, fazer novo deploy e testar uma mensagem real de ponta a ponta. SMTP, destinos explícitos, identidade e contacto de privacidade também são necessários.

A exceção de envio interno para `MH_TEST_EMAIL` permite testar o fornecedor com o legal em rascunho; não permite campanhas reais. O site não trata automaticamente devoluções de e-mail nem garante entrega na caixa de entrada.

## Depois da validação no domínio definitivo

Rever navegação, pesquisa/mapas, PDF, formulários, sessão, teclado e acessibilidade em computador e telemóvel. Confirmar os pedidos externos realmente feitos pela publicação, os direitos das imagens e as condições dos fornecedores. Só após aprovação para lançamento rever títulos, URLs canónicas, sitemap e robots e retirar o `noindex` das páginas públicas que devam aparecer nas pesquisas; painel e dados privados continuam reservados.

### Tirar o `noindex` (só depois de os textos legais serem aprovados)

**Feito a 14/12/2026:** textos legais aprovados (#24), `MH_LEGAL_READY=1` em produção e `noindex` retirado das 6 páginas públicas neste PR. Falta só o passo 4 (Search Console).

Desde a revisão final (14/12/2026) já existem `robots.txt` (não bloqueia páginas, só `/api/`), `sitemap.xml` (as 6 páginas públicas), `favicon.ico`, e as 6 páginas públicas têm descrição, Open Graph, imagem de partilha (`/assets/partilha-marco-horizonte.jpg`) e `canonical` no HTML. Falta só o `noindex`, que está escrito à mão em 9 ficheiros:

| Ficheiro | No lançamento |
|---|---|
| `public/index.html` | tirar |
| `public/contactos/index.html` | tirar |
| `public/trabalhe-connosco/index.html` | tirar |
| `public/privacidade/index.html` | tirar |
| `public/cookies/index.html` | tirar |
| `public/informacao-legal/index.html` | tirar |
| `public/login/index.html` | **manter** (área de gestão) |
| `public/newsletter/index.html` | **manter** (só abre a partir das ligações do e-mail) |
| `public/404.html` | **manter** |

Passos, num PR próprio:

1. Apagar `<meta name="robots" content="noindex,nofollow">` dos 6 ficheiros marcados «tirar». Por exemplo:
   `for f in public/index.html public/{contactos,trabalhe-connosco,privacidade,cookies,informacao-legal}/index.html; do sed -i '' 's|<meta name="robots" content="noindex,nofollow">||' "$f"; done`
2. Atualizar o teste «o noindex continua…» em `tests/server/seo.test.mjs`: as 6 páginas públicas passam a **não** ter `noindex` e as 3 outras continuam com ele.
3. `npm test`, preview, merge. Confirmar em produção com `curl -s https://marcohorizonte.pt/ | grep -c noindex` → `0`.
4. Na Google Search Console (propriedade `https://marcohorizonte.pt/`, validada pelo ficheiro `public/google94f09145a69fd3df.html`, que não se apaga), submeter `https://marcohorizonte.pt/sitemap.xml`.

Em caso de falha do lançamento, seguir a reversão da Parte D: voltar ao último deploy estático pela Vercel. A base e o Blob permanecem para diagnóstico; não apagar dados ou colunas numa reversão de código. Não publicar apenas trocando configurações ou ignorando uma revisão pendente.
