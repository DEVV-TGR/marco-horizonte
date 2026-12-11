# Marco Horizonte

Site e painel das nove lojas. HTML/CSS e módulos JavaScript no navegador; no servidor, uma função Node.js na Vercel com Postgres (Neon) e Blob (reescrita em curso, ver `docs/vercel/`).

## Correr localmente

O arranque local é a mesma função da Vercel que corre na preview e em produção (`vercel dev`), ligada ao ramo `dev` do Neon e aos Blob stores de testes. O servidor Python (`server.py`) já não serve o painel nem os formulários: fica só para os testes Python até ser removido (Tarefa 12).

Requisitos: Node.js 24.x (ver `engines`) e a CLI da Vercel.

Primeira vez (uma só vez por computador):

```sh
npm ci
npm i -g vercel
vercel login
vercel link        # equipa dev-plus1, projeto marco-horizonte
```

Depois, sempre:

```sh
npm run dev
```

Abra http://localhost:3000 (use `localhost`, não `127.0.0.1`: é a única origem que o servidor aceita em Development). Painel: http://localhost:3000/painel/. Use o Chrome ou o Firefox: o cookie da sessão é `Secure`, e estes browsers aceitam-no em `localhost`.

- As variáveis vêm do ambiente **Development** da Vercel; o `vercel dev` lê-as sozinho e nenhum valor fica no repositório. Para as ter também num ficheiro (por exemplo para `npm run db:migrate`): `vercel env pull .env.local --environment=development` (o `.env.local` está no `.gitignore`).
- Conta do painel: as contas são por ramo do Neon. Para entrar localmente é preciso uma conta no ramo `dev`, criada com `node scripts/conta.mjs adicionar <email>` e o SQL gerado colado no SQL Editor do Neon, no ramo `dev` (ver `docs/vercel/REGISTO.md`).
- O correio fica em modo `local`: nada sai por e-mail; as mensagens aparecem na caixa de saída do painel.

`npm test` precisa de `npm ci` e ainda corre os testes Python (Python 3.9+) até à Tarefa 12.

## Estrutura

```text
public/                 Única raiz pública: páginas, css, js, assets e dados públicos
privado/                Painel (HTML, JS e CSS), servido só com sessão
backend/                HTTP, autenticação, conteúdos e comunicações
scripts/                Arranque e verificações
.runtime/               SQLite, currículos e fila de e-mail privados (ignorado no Git)
tests/                  Suites JavaScript e Python
docs/                   Documentação e auditorias
archive/                ZIPs e materiais históricos preservados
server.py               Entrada compatível para Python
preview_mobile.py       Pré-visualização pública isolada, sem APIs de escrita
.env.example            Configuração de exemplo, sem segredos
```

O servidor usa uma lista explícita de recursos públicos e protege páginas, módulos e APIs do painel por sessão HttpOnly. Nunca sirva a raiz do repositório com um servidor estático. O site necessita do backend para formulários, login, newsletter e publicação de conteúdos.

## Funcionalidades

- `/contactos/`: comentários, sugestões e reclamações; seleção de uma loja ou da empresa.
- `/trabalhe-connosco/`: candidatura com informação básica, várias lojas e currículo PDF até 5 MB.
- `/#newsletter`: inscrição com consentimento separado, confirmação por e-mail e cancelamento.
- Painel → **Mensagens e CV**: consultar, marcar como tratado, descarregar CV e eliminar pedidos.
- Painel → **Newsletter**: rascunhos, pré-visualização, teste, envio e estado da caixa de saída.
- Folheto sem animação de folhear, com navegação direta, teclado, zoom e ecrã inteiro.
- Transições entre páginas, movimento reduzido e 404 com verdadeiro estado HTTP 404.

## E-mail e testes locais

Sem configuração adicional, `MH_MAIL_MODE=local`: nenhum e-mail sai do computador. O painel mostra as mensagens, permite pré-visualizá-las e descarregar `.eml`, incluindo anexos. As ligações de confirmação podem ser abertas nessa pré-visualização. O site apresenta explicitamente o modo de teste.

No modo local, a caixa de saída pode usar um endereço fictício. O SMTP exige destinos explícitos em `MH_MESSAGES_EMAIL` e `MH_CAREERS_EMAIL`. Para testar campanhas por SMTP, preencha também `MH_TEST_EMAIL`.

Para ativar o envio real, copie `.env.example` para `.env`, configure `MH_MAIL_MODE=smtp`, servidor SMTP, remetente verificado, credenciais e `MH_SITE_URL` com a origem pública. Reinicie o servidor. Não coloque palavras-passe no JavaScript, em `public/` ou no Git. Se usar Gmail como SMTP, utilize a credencial de aplicação permitida pela conta, nunca a palavra-passe normal no código.

A fila é persistente; o envio decorre em segundo plano. Falhas não são repetidas automaticamente, para evitar duplicados. Após interrupção durante um envio, o estado fica «Entrega por confirmar» e exige verificação junto do fornecedor. «Aceite pelo SMTP» não garante chegada à caixa de entrada. A subscrição é verificada novamente antes de cada envio de campanha. Não existem píxeis de rastreio.

O que falta para o lançamento está explicado em [Preparação para publicação](docs/PARA-PUBLICAR.md).

## Produção e informação legal

A página de contactos reúne o atendimento em loja, o formulário e o e-mail geral quando configurado. A página inicial e a informação legal incluem acesso destacado à plataforma oficial do Livro de Reclamações. As políticas descrevem formulários, recrutamento, newsletter, destinatários, prazos e armazenamento no navegador.

Faltam dados reais da entidade, NIF, registo, sede, contactos de privacidade, entidades das lojas, registos no Livro de Reclamações, alojamento e contratos de fornecedores. Consulte `public/data/legal.json` e [o guia das comunicações](docs/COMUNICACOES.md). Não use dados reais no ambiente de teste.

O servidor Python antigo (até à Tarefa 12, sem `npm start`) exige as salvaguardas de produção já existentes: contas individuais fora da raiz pública e HTTPS com cookie Secure. Os novos formulários ficam bloqueados em produção até configurar SMTP com destinatários explícitos, origem HTTPS, identidade e contacto de privacidade, definir `MH_LEGAL_READY=1` e aprovar o documento em `public/data/legal.json` (`status: "approved"`, `productionApproved: true`) após completar os dados e rever o texto. Não publique apenas alterando estas flags.

Coloque um proxy HTTPS à frente do servidor, preserve o Host e defina `MH_SECURE_COOKIE=1`. Em produção, use uma pasta privada de dados (`MH_DATA_DIR`) e faça cópias das duas bases SQLite e de `newsletter.key`. O servidor não é um serviço de envio de e-mail em massa; para listas grandes, adote um fornecedor com filas, limites e gestão de devoluções.

## Verificar

```sh
npm run check
npm test
```

A regressão de cancelamentos simultâneos também é verificada em PostgreSQL real:

```sh
npm run test:postgres
```

Este comando precisa de PostgreSQL instalado (`initdb` e `pg_ctl` no `PATH`). Cria e remove um cluster temporário local, com socket Unix e sem porta TCP; nunca lê `DATABASE_URL` nem acede ao Neon. A suite habitual continua a usar PGlite.

Inclui autenticação, controlo de acesso, conteúdos, galeria, geolocalização, PDFs, consentimento, cancelamento, retenção, anexos e fila SMTP com fornecedor simulado. A entrega SMTP real depende de credenciais e de um fornecedor; não é simulada como sucesso.

A pré-visualização móvel antiga continua disponível com `python3 preview_mobile.py --port 8012`, mas é apenas de leitura e não disponibiliza os novos formulários. Para testar esses percursos, use o servidor principal num navegador com viewport móvel.

Histórico anterior: [documentação de outubro](docs/README-ANTERIOR-20261014.md).
