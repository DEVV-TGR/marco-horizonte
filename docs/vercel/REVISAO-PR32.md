# Revisão do PR #32

Revisão em 15/12/2026 do ramo `codex/promocoes-newsletter` para `main`, a partir de `b6edfe5dfaa6cbdfee54b601f9af9ef4a47fbdca`. O PR mantém-se em rascunho. O merge publica em produção e continua bloqueado pela validação autenticada da Preview e pela receção do teste SMTP.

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
- **SMTP:** após a rejeição inicial pela revisão automática, o Tomás autorizou explicitamente a transferência temporária das oito variáveis de Preview do ramo `codex/t13-verificacao-preview` para o ramo do PR, o único envio interno para `developerplusteam@gmail.com` e a reposição dos âmbitos e do modo local. O teste e a reposição foram executados; ver sequência abaixo. Não foram mostrados os valores das credenciais. A receção dos dois anexos no Gmail ainda não foi confirmada.
- **produção:** nenhuma migração, configuração, publicação de conteúdo ou envio efetuado nesta revisão. Preparar a sua cópia e migrações apenas depois da validação de Preview e antes de integrar o código que exige as novas colunas.

O CI e o deploy Vercel passaram no commit `1d66f5e`. O PR continuava em rascunho. Antes do teste SMTP, a consulta agregada de `mail` em Preview mostrou 14 mensagens locais, uma enviada anteriormente e nenhuma em fila ou a enviar.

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
6. **Receção pendente:** às 21:45 UTC a pesquisa na sessão Gmail da caixa interna ainda não tinha localizado a mensagem, incluindo pesquisa em todo o correio e pelo identificador exato. Não se considera a entrega nem os dois anexos recebidos só pela aceitação SMTP. Não repetir o envio já marcado `sent`.

Os fixtures de publicação e o rascunho permanecem em Preview para concluir a validação. O upload inicial de PNG/JPG/PDF pela interface da newsletter e os limites de três ficheiros/2 MiB têm cobertura local automatizada; não foram todos reproduzidos na interface remota. O retry tem também a evidência real acima. A limpeza tem a evidência automatizada da tabela; não foi ativado o cron de Preview. A receção dos dois anexos continua a bloquear a conclusão da validação externa; o PR mantém-se em rascunho.
