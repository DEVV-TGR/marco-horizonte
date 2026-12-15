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
- **SMTP:** as oito variáveis específicas existentes continuam limitadas ao ramo `codex/t13-verificacao-preview`. Destino de teste confirmado: `developerplusteam@gmail.com`. A revisão automática rejeitou, antes de executar, a transferência temporária dessas variáveis para o ramo do PR, por faltar autorização específica para mover as credenciais entre ramos. A aprovação explícita foi pedida ao Tomás e continua pendente. Nenhuma variável foi movida e nenhum envio SMTP foi feito nesta revisão. Depois da aprovação: confirmar novamente que não há fila, fazer um único envio real com PNG e PDF, confirmar a receção e repor o modo local com novo deploy.
- **produção:** nenhuma migração, configuração, publicação de conteúdo ou envio efetuado nesta revisão. Preparar a sua cópia e migrações apenas depois da validação de Preview e antes de integrar o código que exige as novas colunas.

O CI e o deploy Vercel passaram no commit `6872335`. O PR continuava em rascunho. Após o novo teste local, a consulta agregada de `mail` em Preview mostrou 14 mensagens locais, uma enviada anteriormente e nenhuma em fila ou a enviar; voltar a confirmar imediatamente antes de ativar SMTP.

## Evidência na Preview em 15/12/2026

- **Quatro espaços:** folheto ativo (15–16/12), segundo folheto agendado (17–18/12), promoção ativa (15–16/12) e promoção terminada (1–2/12), todos identificados com `[TESTE PR32]` e sem valor comercial. Os PDFs do segundo folheto e da promoção terminada abriram no painel. O primeiro folheto terminado também abriu depois de recarregar o painel, lendo a cópia guardada no servidor.
- **Sobreposição:** mudar o início do segundo folheto para 16/12 foi recusado, por coincidir com o último dia do primeiro. A promoção terminada também recusou passar para 16–18/12, por coincidir com a promoção ativa. Os dados guardados anteriores ficaram preservados.
- **Site:** os cenários sem publicações, só folheto, só promoção e ambos ativos mostraram os menus, destaques e secções correspondentes. O menu móvel foi verificado a 390 × 844 com zero, uma e duas publicações; o override do viewport foi removido depois. O PDF ativo abriu com uma página no visualizador público; a promoção ativa também. A página estática de contactos mostrou as duas ligações corretas para as secções da página inicial.
- **HTTP real:** pela CLI autenticada da Vercel, a rota pública respondeu 404 para `id=2` agendado e `id=4` terminado. Uma versão antiga de `id=1` respondeu 404 quando a versão atual estava ativa; sem essa versão antiga, `id=1` respondeu 302. A proteção do deploy foi respeitada através da CLI; isto não é um teste de acesso anónimo à proteção da Vercel. As respostas 404 verificadas tinham `Cache-Control: no-store`.
- **Rascunho:** o editor abriu o PNG e o PDF do fixture e conservou ambos ao guardar. Criou-se um teste em modo local. Retirar o PNG e guardar deixou apenas o PDF no rascunho.
- **.eml:** o ficheiro descarregado pela caixa de saída do painel, depois de retirar o PNG do rascunho, continuou a conter dois anexos: `folheto-a.pdf` (`application/pdf`, 661 bytes) e `cartaz-teste.png` (`image/png`, 521 bytes). Os bytes de ambos foram comparados com os ficheiros originais e eram iguais. O PNG foi depois reposto no rascunho através das referências do envio local, para preparar o teste SMTP.

Os fixtures de publicação e o rascunho permanecem em Preview para concluir o teste interno. O upload inicial de PNG/JPG/PDF pela interface da newsletter e os limites de três ficheiros/2 MiB têm cobertura local automatizada; não foram todos reproduzidos na interface remota. O retry e a limpeza têm a evidência automatizada da tabela acima; o retry com SMTP real e a receção dos dois anexos continuam pendentes. Não foi ativado o cron de Preview. A aceitação pelo SMTP não prova a receção na caixa interna.
