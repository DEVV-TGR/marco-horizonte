# Revisão do PR #32

Revisão em 15/12/2026 do ramo `codex/promocoes-newsletter` para `main`, a partir de `b6edfe5dfaa6cbdfee54b601f9af9ef4a47fbdca`. O PR mantém-se em rascunho. O merge publica em produção e continua bloqueado pela validação autenticada da Preview e pela receção do teste SMTP.

## Resultado da revisão local

Não foi identificado um defeito funcional nos fluxos revistos. Os requisitos pedidos são coerentes com a implementação. Foram acrescentados testes dos casos que não tinham cobertura direta e atualizado o inventário e o esquema em `DADOS.md`.

| Área | Evidência automatizada |
|---|---|
| Datas | A rota pública usa o calendário em `Europe/Lisbon`, com início e fim inclusivos. Testados os instantes imediatamente antes e depois da meia-noite de Lisboa no verão, quando difere de UTC. |
| Sobreposição | Rejeição no dia de fronteira, em ambos os tipos, preservando o PDF anterior. Duas ligações PostgreSQL a tentar ocupar os dois espaços vazios do mesmo tipo só conseguem gravar uma publicação sobreposta. |
| PDFs | A rota pública recusa publicações agendadas, terminadas e versões substituídas. A rota autenticada abre PDFs fora da validade. A leitura pública não consulta a base de dados. O URL direto já obtido do Blob público permanece fora desta proteção. |
| Site | Menus, botões de destaque e secções testados com zero, um folheto, uma promoção e ambos ativos. Navegação das páginas estáticas testada também na mudança de dia e no regresso ao separador. A inspeção visual na Preview, incluindo menu móvel, continua pendente. |
| Editor e anexos | PDF, PNG e JPG; três ficheiros; aceitação de exatamente 2 MiB e recusa acima do limite, também ao juntar ficheiros aos já guardados. Gravar sem alterar anexos conserva-os; retirar referências do rascunho não altera o envio anterior. |
| .eml e retry | O .eml anterior contém os três anexos com os bytes esperados após retirar os anexos do rascunho. Falha de leitura no Blob produz um envio falhado sem transmissão; o retry usa o PNG e PDF originais mesmo depois de o rascunho passar a conter outro ficheiro. |
| Limpeza | O cron conserva anexos antigos referenciados pelo envio mesmo quando já saíram do rascunho; apaga-os quando deixam de ter referências e têm mais de uma hora. |
| Migrações | Em PostgreSQL local descartável, `0005`/`0006` preservam folheto, campanha e MIME de envios existentes; a repetição não aplica nada. |

Verificações locais: `npm test` (358 testes de servidor, sem falhas, e verificações do site), `node tests/publication-nav.mjs`, `npm run check`, `npm run test:postgres` (8 testes, sem falhas) e `git diff --check`. Os testes com HTTP/SMTP/PostgreSQL precisam de permissão para abrir sockets locais; a primeira tentativa restrita falhou por `EPERM`, e a execução com essa permissão passou. O Node local é 26.5.0; o projeto exige Node 24, pelo que o CI no commit final continua necessário.

## Ambientes e validação pendente

- **dev:** cópia anterior `backup-20261215-dev`, com dados e esquema e sem expiração. `0005_publicacoes` e `0006_anexos_newsletter` aplicadas e verificadas; segunda aplicação sem alterações. Registado em `REGISTO.md`.
- **preview:** cópia anterior `backup-20261215-preview`, com dados e esquema e sem expiração. `0005_publicacoes` e `0006_anexos_newsletter` aplicadas em transações e verificadas no SQL Editor de `preview`; as seis versões, a restrição e os tipos das duas colunas foram confirmados. Com confirmação expressa do Tomás foram substituídas as duas cópias de teste de 11/12, mantendo as de 14 e 15/12. As cópias de produção permanecem intactas. Registado em `REGISTO.md`.
- **painel da Preview:** sessão da equipa confirmada. O primeiro folheto sintético ficou preparado no formulário, mas não guardado: a ferramenta de seleção de ficheiros bloqueou e perdeu a ligação antes de confirmar qualquer upload. É necessária seleção manual do primeiro PDF para retomar os testes da interface. Isto é uma limitação da ferramenta de validação, não uma falha comprovada no site.
- **SMTP:** as variáveis específicas existentes estão limitadas ao ramo `codex/t13-verificacao-preview`. Ainda não foi ativado SMTP nem feito qualquer envio nesta revisão. Preparar a configuração específica do ramo do PR, confirmar o destino interno e a ausência de outros envios em fila, fazer um único teste com PNG e PDF, confirmar a receção e repor `MH_MAIL_MODE=local` com novo deploy. Confirmar o modo local no deploy efetivamente servido.
- **produção:** nenhuma migração, configuração, publicação de conteúdo ou envio efetuado nesta revisão. Preparar a sua cópia e migrações apenas depois da validação de Preview e antes de integrar o código que exige as novas colunas.

O CI e o deploy Vercel passaram no commit `6872335`. O PR continuava em rascunho. Antes do teste SMTP, a consulta agregada de `mail` em Preview mostrou 13 mensagens locais, uma enviada e nenhuma em fila ou a enviar; voltar a confirmar imediatamente antes de ativar SMTP.

Antes de concluir: validar dados sintéticos nos quatro espaços da Preview, menus em desktop/móvel, PDFs agendados e terminados no painel, versões públicas, gravação e remoção de anexos, .eml anterior, retry e limpeza. A aceitação pelo SMTP não prova a receção dos dois anexos na caixa interna.
