# Operação

Como manter o Marco Horizonte a funcionar na Vercel no dia a dia. Os valores secretos nunca se escrevem aqui, no Git, nos PRs ou em conversas: só os **nomes** das variáveis. Toda a alteração feita à mão numa consola fica em [REGISTO.md](REGISTO.md).

## Cron de hora a hora (Tarefa 11)

A Vercel chama `GET /api/cron/hourly` ao **minuto 17** de cada hora (`"schedule": "17 * * * *"` no `vercel.json`, em UTC), **só em produção**, com o cabeçalho `Authorization: Bearer <CRON_SECRET>`. Sem esse cabeçalho, ou com outro valor, a rota responde 401 «Pedido não autorizado.» sem tocar na base de dados. Fora de produção não há `CRON_SECRET`, por isso a rota responde sempre 401.

**Porquê o minuto 17 (PR #17):** às 22:00, 23:00 e 00:00 UTC de 12/12/2026, o Neon (plano gratuito) demorou 29 s, 46 s e 47 s a acordar a base de dados suspensa (Neon → Monitoring → System operations → «Start compute»); nas outras horas, menos de 1 s. O pool desiste de cada ligação aos 10 s, por isso as três execuções falharam (500). Longe da hora certa, o arranque deve ser mais rápido.

Cada execução faz, por esta ordem (um passo que falhe não impede os seguintes):

0. **Espera pela base de dados**: `SELECT 1` até responder, uma tentativa por cada 10 s, no máximo **90 s no total**. O prazo é verificado antes de cada tentativa e cada sonda só tem o tempo que resta: um `SELECT 1` sem resposta numa ligação aberta é cortado pelo `query_timeout` do pg e a ligação é descartada. Se a base não responder em 90 s, os passos seguintes correm na mesma e a execução fica falhada (500). Nos logs: `[mh] cron: base de dados pronta ao fim de N s` (quando foram precisas várias tentativas) ou `[mh] cron: base de dados indisponível`. Esta espera conta para os 240 s do envio.
1. **`markUncertain`**: e-mails em `sending` há mais de 15 minutos (função interrompida a meio) passam a `uncertain`. Nunca são repetidos automaticamente.
2. **`purge`**: apaga o que passou do prazo de retenção, antes de entrar no SMTP.
3. **`settleCampaigns`**: fecha campanhas em fila sem envios pendentes, como recuperação de uma execução anterior interrompida.
4. **`dispatch`**: envia o que ficou em fila (`queued`), até 200 mensagens, respeitando `MH_SMTP_HOURLY_LIMIT`. Só começa novos envios durante os primeiros 240 segundos da execução, descontando o tempo dos passos anteriores. O que sobrar sai na hora seguinte.

O prazo é verificado **entre mensagens**; não interrompe um SMTP em curso. A retenção já terminou se a Vercel interromper um envio aos 300 s. Se os passos anteriores consumirem os 240 s, nenhum envio começa nessa execução.

| O que é apagado | Quando |
|---|---|
| Pedidos (mensagens e candidaturas) | 180 dias depois de criados, até 500 por execução. O CV no Blob privado é apagado **primeiro**; se o Blob falhar, só o pedido desse CV fica para a hora seguinte. Os restantes continuam a ser apagados com os e-mails ligados |
| Histórico de e-mails | 7 dias depois de criados, exceto em `queued` ou `sending` |
| Inscrições pendentes na newsletter | 24 h depois de expirarem, com os e-mails ligados |
| Inscrições canceladas | 90 dias depois do cancelamento, com os e-mails ligados |
| Sessões do painel e limites de tentativas | quando expiram |
| Folhetos pendentes (`folhetos/pendentes/` no Blob público) | 24 h depois do envio |
| CV sem pedido (`cv/` no Blob privado) | 1 h depois do envio. Acontece quando o registo do pedido falhou depois de o CV ser gravado |
| PDF do folheto sem dono (`folhetos/` no Blob público) | quando não é o PDF da base de dados nem o do snapshot publicado, tem mais de 1 h e o conteúdo não muda há mais de 1 h. Acontece quando a publicação ou a purga da CDN falharam na troca de folheto. Se o snapshot não puder ser lido, nada é apagado |

Os e-mails em `sending` nunca são apagados por nenhuma regra. Cada regra pode correr várias vezes sem efeitos secundários.

**Resposta:** JSON só com totais, por exemplo `{"uncertain":0,"sent":3,"failed":0,"purged":{"submissions":0,"mail":12,…},"errors":[]}`. Se algum passo falhar, a resposta é **500** e `errors` tem o nome do passo (`uncertain`, `campaigns`, `dispatch` ou o nome da regra). A Vercel mostra essa execução como falhada. Numa limpeza parcial de CV, o total conta os pedidos realmente eliminados e `errors` inclui `submissions`; o lote é subdividido para que um CV indisponível não bloqueie os restantes. Quando o Blob recuperar, os pedidos retidos são eliminados numa execução seguinte.

**Correr à mão** (por exemplo, para confirmar que funciona depois do primeiro deploy): Vercel → projeto `marco-horizonte` → Settings → Cron Jobs → `/api/cron/hourly` → Run. A lista mostra também as últimas execuções.

**Pré-requisito do PR #12:** aplicar `0002_falhas_campanha` e `0003_cursor_limpeza_cv` em cada ambiente antes de usar este código (procedimento em [DADOS.md](DADOS.md)). A coluna guarda apenas se uma campanha teve uma falha cujo histórico já foi apagado. Assim, a limpeza cumpre os sete dias e o painel conserva o resultado correto.

**Blob indisponível:** a limpeza dos CV limita a tentativa de isolamento a 40 chamadas e 20 s no total, com cancelamento da chamada em curso. Os pedidos cujo CV falhou passam para trás na fila e a subdivisão dos grupos falhados continua na hora seguinte. Por isso, CV sempre indisponíveis não bloqueiam os outros; os já isolados só usam o orçamento que sobra. O que não pôde verificar fica para a execução seguinte; pedidos sem CV e as restantes regras continuam. A execução mostra falha e preserva os totais do que conseguiu eliminar.

## Criar e desativar contas do painel (Tarefa 3)

As contas vivem na tabela `accounts` de cada ramo do Neon. O script **nunca liga a uma base de dados**: imprime o SQL para colar no SQL Editor do Neon.

**Criar** (ou mudar a palavra-passe de) uma conta:

1. No computador de quem vai usar a conta, ou com essa pessoa ao lado: `node scripts/conta.mjs adicionar pessoa@exemplo.pt`.
2. A palavra-passe é escrita duas vezes, **sem eco**. Nunca passa pelo chat, pelo Git ou por um ficheiro.
3. O script imprime um `INSERT … ON CONFLICT`. Colá-lo no Neon → `marco-horizonte` → ramo certo (`main` para produção) → SQL Editor e correr.
4. Registar em `REGISTO.md`: data, quem, o e-mail da conta e o ramo (nunca a palavra-passe nem o hash).

**Desativar** uma conta: `node scripts/conta.mjs desativar pessoa@exemplo.pt` e correr o SQL impresso no mesmo sítio. As sessões abertas dessa conta deixam de valer no pedido seguinte. Registar em `REGISTO.md`.

## Recuperar ou mudar a palavra-passe do painel

Antes de publicar esta funcionalidade, aplicar a migração `0004_recuperar_palavra_passe` em cada ramo Neon conforme a secção seguinte (o que acrescenta está em [DADOS.md](DADOS.md#esquema-da-base-de-dados-dbmigrations)). Sem ela, o login e o resto do painel continuam a funcionar; só a recuperação e a mudança de palavra-passe falham. Em preview, confirmar o fluxo com uma conta de teste cujo e-mail a equipa controle. A recuperação usa `MH_SITE_URL` (ou o endereço do ramo na preview, se não houver um URL configurado) e o SMTP do ambiente. Com `MH_MAIL_MODE=local`, o formulário informa que o envio está indisponível. A mudança no painel continua disponível.

O pedido responde da mesma forma para contas ativas e endereços desconhecidos. A ligação é de uso único e expira após 30 minutos. O e-mail usa o mesmo modelo HTML dos outros (logo, botão «Definir nova palavra-passe» e a ligação por extenso), com a parte de texto. A Vercel envia-o em segundo plano pelo SMTP, fora da caixa de saída do painel, para que o token em claro não seja guardado na fila. Se houver uma falha de envio, verificar os logs da função e voltar a pedir a ligação após cinco minutos. Mudar ou recuperar a palavra-passe invalida as sessões existentes da conta.

## Aplicar migrações (Tarefa 2)

O passo a passo está em [DADOS.md](DADOS.md#aplicar-as-migrações-à-mão). Em resumo: nunca no build; à mão, pela ordem `dev` → `preview` → `main`; **sempre com uma cópia de segurança antes** (secção seguinte); `npm run db:migrate` com `DATABASE_URL_UNPOOLED` exportada só nessa shell; registar em `REGISTO.md`.

## Cópias de segurança

As cópias são **ramos do Neon** criados a partir do ramo a proteger. No Neon os nomes dos ramos são únicos no projeto, por isso levam também o ramo de origem: `backup-AAAAMMDD-<origem>` (por exemplo `backup-20261214-main`).

**Quando:**

- **antes de cada migração em `main`** (e, por cuidado, também em `preview` e `dev`);
- **uma vez por semana** para `main`, por exemplo à segunda-feira.

**Como:** Neon → `marco-horizonte` → Branches → New branch → origem `main` → incluir dados e esquema → nome `backup-AAAAMMDD-main` → Auto-delete **14 dias** depois da criação.

**Quantas:** manter as **2 mais recentes** de cada origem e apagar as mais antigas (o plano Free do Neon tem um número limitado de ramos). Registar a criação e a remoção em `REGISTO.md`.

Uma cópia de segurança contém dados pessoais (pedidos, CV referenciados, subscritores). Tem as mesmas regras de acesso que a base principal e **não** é limpa pelo cron: por isso só se guardam as 2 mais recentes.

**Porquê 14 dias:** a política de privacidade publicada diz que um dado apagado pode ficar nestas cópias até cerca de 2 semanas. Uma cópia sem eliminação automática deixa de cumprir esse prazo se ninguém a apagar à mão. Como as cópias expiram sozinhas, a cópia semanal de `main` tem mesmo de ser feita: sem ela, ao fim de 14 dias não há nenhuma.

Os ficheiros do Blob (CV e PDF do folheto) **não** são copiados por estes ramos. O conteúdo das lojas e os metadados do folheto estão na base de dados; o PDF do folheto pode voltar a ser carregado pelo painel.

## Repor uma cópia

Só em caso de perda ou corrupção de dados (por exemplo, uma migração que correu mal). Decidir com o Tomás antes de começar.

1. **Parar escritas, se possível:** pôr `MH_LEGAL_READY=0` em Production e fazer *redeploy*; os formulários públicos fecham. O painel continua a aceitar gravações, por isso avisar a equipa para não o usar.
2. **Guardar o estado atual:** criar um ramo `antes-reposicao-AAAAMMDD` a partir de `main`, para poder voltar atrás.
3. **Repor:** Neon → `marco-horizonte` → Branches → `main` → Restore, escolhendo como origem o ramo `backup-AAAAMMDD-main` (ou um instante anterior, se ainda estiver dentro da janela de histórico do plano). Confirmar os nomes exatos dos botões na consola: podem mudar.
4. **Republicar o snapshot:** entrar no painel e usar **«Repor dados»** numa loja que não tenha alterações próprias, para o site voltar a ler as lojas e o folheto da base reposta. Não usar «Guardar alterações» só para republicar: grava a loja inteira em `store_overrides` e ela deixa de receber as correções feitas em `conteudo/base/lojas.json`.
5. **Verificar:** `/api/saude`, o site (lojas e folheto), o login no painel e o separador Comunicações.
6. Voltar a pôr `MH_LEGAL_READY=1` (se estava) e fazer *redeploy*.
7. Registar tudo em `REGISTO.md`, incluindo o intervalo de tempo cujos dados se perderam.

Pedidos com CV criados **depois** da cópia ficam com o CV no Blob sem pedido na base: o cron apaga-os uma hora depois, como qualquer CV sem dono.

## Acompanhar falhas de envio

**No painel** (Comunicações → caixa de saída), cada e-mail tem um estado:

| Estado | O que quer dizer | O que fazer |
|---|---|---|
| `queued` | à espera de sair | nada. Se ficar muitas horas, o limite por hora (`MH_SMTP_HOURLY_LIMIT`) foi atingido ou o envio está a falhar: ver os logs |
| `sending` | a sair agora | nada. Passa a `uncertain` se ficar mais de 15 min |
| `sent` | o servidor SMTP aceitou | nada |
| `failed` | o servidor SMTP não aceitou | confirmar a configuração SMTP (variáveis `MH_SMTP_*`, palavra-passe da caixa) e usar **Repetir** |
| `uncertain` | a função parou a meio do envio | **nunca** se repete sozinho. Ver na pasta de enviados da caixa de suporte (webmail da Equiregis) se o e-mail saiu; só se não saiu, reenviar à mão |
| `cancelled` | campanha para alguém que cancelou entretanto | nada |

**Na base de dados** (Neon → `main` → SQL Editor), para uma visão geral:

```sql
SELECT state, count(*) FROM mail GROUP BY state ORDER BY state;
```

**Nos logs** (secção seguinte): `[mh] envio SMTP falhou` (o servidor recusou ou não respondeu) e `[mh] cron: envio da fila falhou` (erro antes de chegar ao SMTP, por exemplo na base de dados).

Se `failed` aparecer de repente em muitos e-mails, a causa mais provável é a palavra-passe da caixa de suporte (alterada na Equiregis sem atualizar `MH_SMTP_PASSWORD`) ou o limite do servidor.

## O que fazer se uma chave for exposta

«Exposta» quer dizer que apareceu num sítio onde não devia (Git, chat, captura de ecrã, log, e-mail). Em todos os casos:

1. Gerar o valor novo **diretamente onde vai ser usado** (`openssl rand -hex 32` para as chaves hexadecimais; a consola do serviço para as restantes) e colá-lo na Vercel, sem passar por outro sítio.
2. Na Vercel, as variáveis só valem para deploys novos: fazer **Redeploy** de produção depois de mudar.
3. Apagar o valor exposto do sítio onde apareceu, se possível (num commit já enviado não chega apagar: o valor fica no histórico, por isso trocá-lo é obrigatório).
4. Registar em `REGISTO.md` o nome da variável, a data e quem trocou (nunca o valor).

| Variável | Risco | O que muda ao trocar |
|---|---|---|
| `CRON_SECRET` | alguém pode correr o cron (envia a fila e limpa o que já passou do prazo; não expõe dados) | nada para quem usa o site. Trocar em Production |
| `MH_HASH_KEY` | permite ligar os IPs pseudonimizados dos limites de tentativas | os contadores de tentativas recomeçam do zero. Trocar no ambiente afetado |
| `MH_NEWSLETTER_KEY` | com o id de um subscritor (não é público), dá para criar a ligação de cancelamento dele | **cuidado:** as ligações de cancelamento dos e-mails já enviados continuam a funcionar até o subscritor receber o e-mail seguinte (que grava a ligação nova). Trocar só com este efeito aceite |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | acesso total à base desse ramo | trocar a palavra-passe do *role* no Neon (Roles → Reset password) e atualizar as duas variáveis na Vercel. Em produção, as variáveis vêm da integração Vercel ↔ Neon: confirmar em Vercel → Storage que ficaram atualizadas |
| `MH_BLOB_PRIVADO_READ_WRITE_TOKEN` | **acesso aos CV** (dados pessoais) | gerar um token novo para o store em Vercel → Storage → store → ligação ao projeto, e revogar o antigo. Avaliar com o responsável pelos dados se é preciso notificar |
| `MH_BLOB_PUBLICO_READ_WRITE_TOKEN` | alguém pode trocar ou apagar o PDF do folheto e o snapshot | o mesmo procedimento do token privado |
| `MH_SMTP_PASSWORD` | alguém pode enviar e-mails pela caixa de suporte | trocar a palavra-passe da caixa na Equiregis (o Tomás) e depois `MH_SMTP_PASSWORD` na Vercel |
| palavra-passe de uma conta do painel | acesso ao painel | a própria pessoa muda-a no painel («Mudar palavra-passe») ou pede uma ligação em `/login/` («Esqueceu-se da palavra-passe?»); as duas terminam todas as sessões da conta. Se o e-mail da conta também estiver comprometido, desativá-la (`scripts/conta.mjs desativar`) ou criá-la outra vez com uma palavra-passe nova (`scripts/conta.mjs adicionar`) |

## Onde ver os logs

- **Vercel → projeto `marco-horizonte` → Logs**: os logs da função, por ambiente (Production, Preview). Filtrar por `[mh]`: todas as mensagens da aplicação começam assim.
- **Vercel → Settings → Cron Jobs**: as últimas execuções do cron e o resultado de cada uma.
- **Neon → `marco-horizonte` → Monitoring**: ligações, tempo de CPU e quando a base acorda e adormece.

A Vercel guarda os logs durante pouco tempo (depende do plano): o que for importante passa para `REGISTO.md`.

**O que os logs nunca têm** (Global Constraints): e-mails, nomes, telefones, mensagens, IPs, tokens, cookies, conteúdos de CV, ids de pedidos ou caminhos de ficheiros. Só o nome da rota e o código de resposta (`[mh] GET /api/cron/hourly 500`), o nome da variável em falta (`[mh] configuração inválida: MH_HASH_KEY`) ou textos fixos (`[mh] cron: limpeza submissions falhou`). Se aparecer alguma coisa diferente, é um erro a corrigir.

## Folhetos, promoções especiais e anexos da newsletter

Aplicar `0005_publicacoes` e `0006_anexos_newsletter` segundo o procedimento de migração acima. Em cada tipo de publicação, o painel tem dois espaços para poder manter um PDF em vigor e preparar o seguinte. Os períodos do mesmo tipo não se podem sobrepor. A validade inclui as datas inicial e final em `Europe/Lisbon`. A página pública lê o calendário do snapshot; à entrada de cada PDF, a função confirma a validade e a versão. O painel autenticado consegue abrir os PDFs fora do período para os preparar. Uma ligação direta ao Blob público já obtida anteriormente pode continuar a abrir o PDF.

Nas Definições do painel, «Repor dados do servidor» repõe as lojas e retira os quatro espaços (folhetos e promoções especiais, incluindo os agendados) e os seus PDFs. «Importar para o servidor» só substitui o primeiro espaço. A visão geral e «Folheto guardado» mostram o folheto em vigor dos espaços 1 e 2; se não houver, o próximo agendado; se também não houver, o último a terminar.

Na Preview, validar as duas publicações com PDFs sintéticos, datas ativas e datas futura/passada, incluindo o menu móvel, a consulta autenticada e o download público. Na newsletter, guardar um rascunho com uma imagem e um PDF, retirar um anexo e confirmar que o .eml de um teste anterior ainda o contém. Para validar o SMTP, usar a caixa interna configurada para a Preview e repor o modo local depois do teste.
