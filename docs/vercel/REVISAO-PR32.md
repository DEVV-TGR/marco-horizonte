# Revisão do PR #32

> **Estado a 16/12/2026: integrado e em produção.** As migrações `0005` e `0006` foram aplicadas em `main` depois da cópia `backup-20261216-main`, e o PR foi integrado às 08:41 UTC (`a2a3677`). O texto abaixo é o registo da revisão anterior ao merge: onde diz que o PR está em rascunho ou que a produção não foi alterada, descreve esse momento. Os passos seguintes estão em [REGISTO.md](REGISTO.md).
>
> **Erros encontrados depois do merge**, corrigidos num PR próprio (`fix/publicacoes-painel`): «Repor dados do servidor» só retirava o folheto do primeiro espaço; a newsletter podia levar a ligação para o folheto sem haver um em vigor; a visão geral do painel ignorava o segundo folheto.

Revisão em 15–16/12/2026 do ramo `codex/promocoes-newsletter` para `main`, a partir de `b6edfe5dfaa6cbdfee54b601f9af9ef4a47fbdca`. O PR mantém-se em rascunho por instrução do Tomás. A receção do único teste SMTP, com PNG e PDF, foi confirmada pelo Tomás e pelas capturas fornecidas nesta conversa. A evidência e os limites das verificações estão descritos abaixo. O merge publica em produção; a sua cópia de segurança e as migrações em `main` ainda não foram feitas nesta revisão.

## Resultado da revisão local

Não foi identificado um defeito funcional nos fluxos revistos. Os requisitos pedidos são coerentes com a implementação. Foram acrescentados testes dos casos que não tinham cobertura direta e atualizado o inventário e o esquema em `DADOS.md`.

| Área | Evidência automatizada |
|---|---|
| Datas | A rota pública usa o calendário em `Europe/Lisbon`, com início e fim inclusivos. Testados os instantes imediatamente antes e depois da meia-noite de Lisboa no verão, quando difere de UTC. |
| Sobreposição | Rejeição no dia de fronteira, em ambos os tipos, preservando o PDF anterior. Duas ligações PostgreSQL a tentar ocupar os dois espaços vazios do mesmo tipo só conseguem gravar uma publicação sobreposta. |
| PDFs | A rota pública recusa publicações agendadas, terminadas e versões substituídas. A rota autenticada abre PDFs fora da validade. A leitura pública não consulta a base de dados. O URL direto já obtido do Blob público permanece fora desta proteção. |
| Site | Menus, botões de destaque e secções testados com zero, um folheto, uma promoção e ambos ativos. Navegação das páginas estáticas testada também na mudança de dia e no regresso ao separador. Ver evidência adicional da Preview abaixo. |
| Editor e anexos | PDF, PNG e JPG; três ficheiros; aceitação de exatamente 2 MiB e recusa acima do limite, também ao juntar ficheiros aos já guardados. Gravar sem alterar anexos conserva-os; retirar referências do rascunho não altera o envio anterior. |
| .eml e retry | O .eml anterior contém os três anexos com os bytes esperados após retirar os anexos do rascunho. Falha de leitura no Blob produz um envio falhado sem transmissão; o retry usa o PNG e PDF originais mesmo depois de o rascunho passar a conter outro ficheiro. |
| Limpeza | O cron conserva anexos antigos referenciados pelo envio mesmo quando já saíram do rascunho; apaga-os quando deixam de ter referências e têm mais de uma hora. |
| Migrações | Em PostgreSQL local descartável, `0005`/`0006` preservam folheto, campanha e MIME de envios existentes; a repetição não aplica nada. |

Verificações locais: `npm test` (358 testes de servidor, sem falhas, e verificações do site), `node tests/publication-nav.mjs`, `npm run check`, `npm run test:postgres` (8 testes, sem falhas) e `git diff --check`. Os testes com HTTP/SMTP/PostgreSQL precisam de permissão para abrir sockets locais; a primeira tentativa restrita falhou por `EPERM`, e a execução com essa permissão passou. O Node local é 26.5.0; o projeto exige Node 24, pelo que o CI no commit final continua necessário.

## Ambientes e validação pendente

- **dev:** cópia anterior `backup-20261215-dev`, com dados e esquema e sem expiração. `0005_publicacoes` e `0006_anexos_newsletter` aplicadas e verificadas; segunda aplicação sem alterações. Registado em `REGISTO.md`.
- **preview:** cópia anterior `backup-20261215-preview`, com dados e esquema e sem expiração. `0005_publicacoes` e `0006_anexos_newsletter` aplicadas em transações e verificadas no SQL Editor de `preview`; as seis versões, a restrição e os tipos das duas colunas foram confirmados. Com confirmação expressa do Tomás foram substituídas as duas cópias de teste de 11/12, mantendo as de 14 e 15/12. As cópias de produção permanecem intactas. Registado em `REGISTO.md`.
- **painel da Preview:** sessão da equipa confirmada. O Tomás selecionou manualmente o primeiro PDF depois de a ferramenta de seleção de ficheiros bloquear. O upload, a gravação, a republicação e a abertura foram depois executados e verificados pelo painel. Os restantes três espaços e o rascunho inicial com anexos foram preparados diretamente no Blob de testes e no SQL Editor de `preview`, como fixtures; esta preparação não prova o upload desses ficheiros pelo editor.
- **SMTP:** após a rejeição inicial pela revisão automática, o Tomás autorizou explicitamente a transferência temporária das oito variáveis de Preview do ramo `codex/t13-verificacao-preview` para o ramo do PR, o único envio interno para `developerplusteam@gmail.com` e a reposição dos âmbitos e do modo local. O teste e a reposição foram executados; ver sequência abaixo. Não foram mostrados os valores das credenciais. A receção dos dois anexos foi confirmada pelo Tomás e pelas capturas do e-mail recebido.
- **produção:** nenhuma migração, configuração, publicação de conteúdo ou envio efetuado nesta revisão. Preparar a sua cópia e migrações apenas depois da validação de Preview e antes de integrar o código que exige as novas colunas.

O CI e o deploy Vercel passaram no commit `4735bd0`, incluindo os testes em Node 24. O PR continuava em rascunho. Antes do teste SMTP, a consulta agregada de `mail` em Preview mostrou 14 mensagens locais, uma enviada anteriormente e nenhuma em fila ou a enviar.

## Evidência na Preview em 15/12/2026

- **Quatro espaços:** folheto ativo (15–16/12), segundo folheto agendado (17–18/12), promoção ativa (15–16/12) e promoção terminada (1–2/12), todos identificados com `[TESTE PR32]` e sem valor comercial. Os PDFs do segundo folheto e da promoção terminada abriram no painel. O primeiro folheto terminado também abriu depois de recarregar o painel, lendo a cópia guardada no servidor.
- **Sobreposição:** mudar o início do segundo folheto para 16/12 foi recusado, por coincidir com o último dia do primeiro. A promoção terminada também recusou passar para 16–18/12, por coincidir com a promoção ativa. Os dados guardados anteriores ficaram preservados.
- **Site:** os cenários sem publicações, só folheto, só promoção e ambos ativos mostraram os menus, destaques e secções correspondentes. O menu móvel foi verificado a 390 × 844 com zero, uma e duas publicações; o override do viewport foi removido depois. O PDF ativo abriu com uma página no visualizador público; a promoção ativa também. A página estática de contactos mostrou as duas ligações corretas para as secções da página inicial.
- **HTTP real:** pela CLI autenticada da Vercel, a rota pública respondeu 404 para `id=2` agendado e `id=4` terminado. Uma versão antiga de `id=1` respondeu 404 quando a versão atual estava ativa; sem essa versão antiga, `id=1` respondeu 302. A proteção do deploy foi respeitada através da CLI; isto não é um teste de acesso anónimo à proteção da Vercel. As respostas 404 verificadas tinham `Cache-Control: no-store`.
- **Rascunho:** o editor abriu o PNG e o PDF do fixture e conservou ambos ao guardar. Criou-se um teste em modo local. Retirar o PNG e guardar deixou apenas o PDF no rascunho.
- **.eml:** o ficheiro descarregado pela caixa de saída do painel, depois de retirar o PNG do rascunho, continuou a conter dois anexos: `folheto-a.pdf` (`application/pdf`, 661 bytes) e `cartaz-teste.png` (`image/png`, 521 bytes). Os bytes de ambos foram comparados com os ficheiros originais e eram iguais. O PNG foi depois reposto no rascunho através das referências do envio local, para preparar o teste SMTP.

## Teste SMTP e reposição

1. As oito variáveis `MH_MAIL_MODE`, `MH_TEST_EMAIL`, `MH_MAIL_FROM` e `MH_SMTP_HOST`/`PORT`/`SECURITY`/`USER`/`PASSWORD` foram temporariamente limitadas ao ramo do PR. Confirmado o destino interno `developerplusteam@gmail.com`. O modo original do ramo antigo era `local` e foi guardado para reposição. Nenhuma variável de Production foi alterada.
2. Deploy SMTP de Preview `dpl_Csg2YSfoZZNdAr93SsoE7EYL7qiQ` Ready; o alias respondeu `testMode:false`. Confirmado novamente que o rascunho tinha dois anexos e não havia fila.
3. O PNG sintético ficou temporariamente indisponível no Blob de testes, com cópia local verificada. O teste criado pelo painel falhou antes do transporte SMTP, conservando as referências dos dois ficheiros. O PNG foi imediatamente reposto com o mesmo identificador e bytes. Este passo não enviou mensagem ao fornecedor.
4. O PNG foi retirado do rascunho pelo editor e a alteração foi guardada. A repetição do envio falhado foi confirmada no diálogo do painel. O envio `ea7f05656db6d7476249428dd2b437d8` iniciou o retry às **21:40:19 UTC** e passou a `sent`/«Aceite pelo SMTP», usando os dois anexos do envio anterior. Não foi lançada nenhuma campanha nem criado outro envio SMTP. As referências de entrega desse envio foram libertadas após o sucesso, como previsto; a campanha ficou `draft` com apenas o PDF.
5. As oito variáveis regressaram ao ramo de teste original, incluindo `MH_MAIL_MODE=local`. Verificação por API: as oito chaves no ramo original, nenhuma variável específica no ramo do PR, modo original `local`. O deploy de reposição `dpl_8WA5agQr8qFa6CozXgVVhwryHt3D` ficou Ready e recebeu o alias da Preview. A API respondeu `testMode:true` e o painel voltou a mostrar o modo local. Fila final: 14 mensagens `local`, 2 `sent` (uma anterior e a do teste), nenhuma em fila ou a enviar.
6. **Receção confirmada:** o Tomás confirmou que recebeu o e-mail e forneceu duas capturas. Mostram o assunto/conteúdo `[TESTE PR32] Anexos Preview`, o anexo `folheto-a.pdf` e o PNG sintético azul. A captura mostra o remetente às 21:40 e o relógio do telemóvel às 21:41. A pesquisa na sessão web não tinha localizado o e-mail, mas não permite concluir que houve atraso ou falha de entrega. Esta evidência fecha a pendência de receção do teste; não foi preciso enviar outra mensagem nem consultar os logs do fornecedor. Não repetir o envio já marcado `sent`.

## Imagens do e-mail recebido

As capturas mostram duas imagens do modelo que não carregaram: o logo e a fotografia do cabeçalho. O HTML do `.eml` usa `config.siteUrl` para ambos, neste teste o domínio da Preview. Consultas HTTP sem autenticação confirmaram `302` nas duas imagens da Preview e redirecionamento para `vercel.com/sso-api`. A proteção do deploy impede a leitura pública dessas imagens pelo cliente de e-mail.

Nos endereços equivalentes de produção, as consultas responderam `200 image/png` para o logo e `200 image/jpeg` para a fotografia. Não se alterou a proteção da Preview nem o modelo para contornar esta limitação. A apresentação do e-mail com imagens de produção num cliente de correio não foi testada nesta revisão. O bloco azul junto ao PDF é o próprio PNG sintético de 240 × 120 píxeis, preparado com cor uniforme; não é uma imagem do cabeçalho em falta.

## Editor na Preview em 16/12/2026

O Tomás selecionou os três ficheiros no editor da campanha sintética `[TESTE PR32] Editor PDF PNG JPG`. O painel guardou o upload e, após recarregar e editar novamente, mostrou os três nomes. Guardar sem alterações também teve sucesso. Foi criado apenas um teste **local** (`5057b5ffe1db771c8d19836a0faeda2f`), sem transmissão SMTP. Depois, os três anexos foram retirados pelo editor e o rascunho foi guardado e reaberto: a lista ficou vazia.

O `.eml` desse teste, descarregado pelo painel **depois** da remoção, continuou com os três ficheiros. Os bytes de cada anexo foram comparados com os originais e eram iguais:

| Ficheiro | Tipo MIME | Bytes |
|---|---|---:|
| `cartaz-teste.png` | `image/png` | 521 |
| `folheto-a.pdf` | `application/pdf` | 661 |
| `fotografia-teste.jpg` | `image/jpeg` | 194446 |
| **Total** | | **195628** |

Isto confirma upload, conservação e remoção dos três formatos pela interface remota, e a independência dos anexos de um envio já criado. Os limites exatos de 2 MiB e a recusa de um quarto ficheiro têm cobertura automatizada local; não foram reproduzidos na interface remota. O painel continuava em modo local e a caixa de saída passou a 17 registos.

Os fixtures de publicação e os dois rascunhos permanecem em Preview, identificados como `[TESTE PR32]`, para revisão da equipa. O retry tem também a evidência real acima. A limpeza tem a evidência automatizada da tabela; não foi ativado o cron de Preview. O teste de entrega dos dois anexos está confirmado e o correio foi reposto em modo local. O PR mantém-se em rascunho e produção não foi alterada.
