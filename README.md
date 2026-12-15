# Marco Horizonte

Site e painel das nove lojas: HTML/CSS e JavaScript no navegador, uma função Node.js 24 na Vercel, Postgres no Neon e ficheiros no Vercel Blob.

**Em produção desde 12/12/2026** em https://marcohorizonte.pt (Vercel, equipa `dev-plus1`, projeto `marco-horizonte`, região `fra1`). Cada merge para `main` publica em produção; cada PR tem uma preview, protegida pelo SSO da Vercel. O histórico da passagem a produção (Partes A a D) está em [`docs/vercel/REGISTO.md`](docs/vercel/REGISTO.md).

Estado atual:

- Os formulários públicos (contactos, candidaturas, newsletter) estão **abertos** desde 14/12/2026 (`MH_LEGAL_READY=1`, textos legais aprovados). Os avisos vão para `geral@marcohorizonte.pt`; o `suporte@` só envia. Para os fechar: `MH_LEGAL_READY=0` e novo deploy.
- Lançado a 14/12/2026: as 6 páginas públicas aparecem no Google; `/login/`, `/newsletter/` e a 404 continuam com `noindex` (ver [`docs/PARA-PUBLICAR.md`](docs/PARA-PUBLICAR.md)).
- Quem mantém: DevPlus (Tomás e Adriano). Contacto para segurança: `developerplusteam@gmail.com`.

## Correr localmente

Requisitos: Node.js 24.x (o `.nvmrc` fixa a versão: `nvm use`), npm e a CLI da Vercel. O desenvolvimento usa a mesma função da preview, ligada ao ramo `dev` do Neon e aos Blob stores de testes.

Primeira configuração:

```sh
npm ci
npm i -g vercel
vercel login
vercel link        # equipa dev-plus1, projeto marco-horizonte
npm run dev
```

Abra http://localhost:3000; painel em http://localhost:3000/painel/. Use `localhost`, que é a origem aceite em Development, e Chrome ou Firefox para o cookie `Secure` em HTTP local.

`npm run dev` passa por `scripts/dev.mjs`: fixa a porta 3000, verifica a CLI e a ligação ao projeto e impede que o Development Command da Vercel invoque o próprio script em ciclo. No projeto Vercel, use preset **Other**, sem Development Command personalizado. O lançador é mantido por essas verificações.

As variáveis são lidas do ambiente **Development** da Vercel. `.env.example` lista apenas os nomes; não contém configuração utilizável nem segredos. Se precisar das variáveis para um comando local separado:

```sh
vercel env pull .env.local --environment=development
```

O ficheiro é privado e ignorado pelo Git. Este comando não exporta as variáveis para a shell; carregue-as no processo que precisa delas. As credenciais de produção permanecem nas consolas Vercel/Neon. Ver [variáveis por ambiente](docs/vercel/VARIAVEIS.md).

As contas pertencem a cada ramo do Neon. Para criar uma conta de desenvolvimento, execute `node scripts/conta.mjs adicionar <email>` e aplique o SQL no ramo `dev`, como descrito em [Operação](docs/vercel/OPERACAO.md). A palavra-passe é pedida sem eco. Não existe conta de demonstração de acesso automático.

Em Development e Preview mantenha `MH_MAIL_MODE=local`: as mensagens ficam na caixa de saída do painel e nenhum e-mail é enviado. Em produção o correio sai pelo SMTP da Equiregis.

## Estrutura

```text
public/                 Raiz estática pública: páginas, estilos, módulos e assets
privado/                HTML, JS e CSS do painel, servidos só com sessão
api/index.js            Entrada da função da Vercel
server/                 Rotas, autenticação, conteúdo, comunicações e retenção
conteudo/base/          Dados base e configuração legal pública
db/migrations/         Migrações SQL versionadas, aplicadas manualmente
scripts/                Arranque, contas, verificações e migrações
tests/                  Testes JavaScript do site e do servidor
docs/vercel/            Arquitetura, segurança, dados, variáveis e operação
docs/historico/         Guias antigos, conservados como registo
archive/                Materiais históricos preservados (≈145 MB; não publicado)
.github/workflows/      CI: check, test e test:postgres em cada PR e push para main
.env.example            Referência de nomes de variáveis, sem segredos
```

Só `public/` é publicado como estático. Os caminhos reservados do painel e dos dados públicos são servidos pela função; não coloque ficheiros estáticos nesses caminhos, porque na Vercel ganham aos rewrites. O site público lê o snapshot do Blob, sem consultar o Neon a cada visita. [Arquitetura](docs/vercel/ARQUITETURA.md).

## Funcionalidades

- Contactos: mensagens, sugestões e reclamações, dirigidas à empresa ou a uma loja.
- Candidaturas: várias lojas e currículo PDF até **4 MB**, enviado em multipart e guardado no Blob privado.
- Newsletter com consentimento separado, dupla confirmação e cancelamento.
- Painel: edição e reposição de lojas, upload direto do folheto, pedidos, CV, campanhas e caixa de saída.
- Folheto até 30 MB e 40 páginas, com validação antes de publicar.
- Sessões de oito horas; acesso ao painel e às suas APIs protegido em cada pedido.

O modo `local` do correio significa caixa de saída de teste. O conteúdo partilhado é sempre `server`; não é necessário ativar um segundo backend. Os percursos móveis são testados no mesmo servidor, com o viewport do navegador ou um dispositivo de teste.

## Verificar

```sh
npm test
npm run check
npm run test:postgres
```

`npm test` executa os testes JavaScript do site e do servidor com Node. Inclui um fixture independente de hash do backend anterior, preservando a compatibilidade das palavras-passe sem executar esse backend.

`npm run test:postgres` precisa de PostgreSQL instalado (`initdb` e `pg_ctl` no PATH). Cria e remove um cluster local descartável, só com socket Unix, sem ler `DATABASE_URL` nem aceder ao Neon. Cobre concorrência real e migrações. Os testes HTTP/SMTP usam servidores locais e precisam de permissão para abrir portas de teste.

`npm run e2e:server` arranca, em `http://localhost:3100` (outra porta com `PORT`), o site e a função reais com um Postgres local descartável, Blob em memória e um servidor SMTP de captura: os formulários públicos ficam ativos sem enviar nenhum e-mail para fora do computador. Serve para verificar percursos no navegador; as mensagens capturadas veem-se em `/__e2e/mail` e a conta do painel está no próprio ficheiro (`tests/e2e/server.mjs`). Precisa do mesmo PostgreSQL local que `test:postgres`.

O GitHub Actions (`.github/workflows/ci.yml`) corre `npm run check`, `npm test` e `npm run test:postgres` em Node 24 em cada PR e em cada push para `main`, sem segredos nem acesso ao Neon, ao Blob ou ao SMTP.

A suite não prova a entrega pelo fornecedor SMTP nem substitui a verificação na preview de cada PR (páginas, mapa, pesquisa de morada, folheto e painel).

## Publicação e operação

O `main` é a produção: cada PR parte do `main`, é revisto pelo Adriano e verificado na preview antes do merge. Migrações de base de dados são manuais, com cópia anterior e pela ordem `dev` → `preview` → `main`, nunca no build. Qualquer alteração em consolas (Vercel, Neon, GitHub, DNS) fica registada em [`docs/vercel/REGISTO.md`](docs/vercel/REGISTO.md).

Os formulários de produção só abrem com SMTP, destinos explícitos, identidade do operador e contacto de privacidade configurados, `MH_LEGAL_READY=1` e `conteudo/base/legal.json` aprovado (`status: "approved"`, `productionApproved: true`). O conteúdo legal continua sujeito a revisão humana; alterar flags não a substitui. O envio interno de teste de campanhas tem a exceção documentada em [Comunicações](docs/COMUNICACOES.md).

- [Guias da Vercel](docs/vercel/README.md)
- [Segurança](docs/vercel/SEGURANCA.md)
- [Comunicações e retenção](docs/COMUNICACOES.md)
- [Preparação para publicação](docs/PARA-PUBLICAR.md)
- [Contas, cópias, recuperação e incidentes](docs/vercel/OPERACAO.md)

Os guias datados de outubro/novembro e o plano original são registos históricos. As instruções atuais estão neste README e em `docs/vercel/`. Dados privados antigos em `.runtime/` não são importados, publicados ou eliminados por esta limpeza do código.
