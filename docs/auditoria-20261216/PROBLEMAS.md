# Registo de problemas

## MH-01 — Um HTTP 200 inesperado apaga os dados do formulário

**Gravidade média · corrigido localmente.** Afeta contactos, candidaturas, inscrição e ações da newsletter. Pode obrigar o visitante a reescrever um pedido e, quando a operação chegou a um intermediário mas falta confirmação, induzi-lo a repetir a operação.

**Localização e causa.** [`public/js/forms.js`](../../public/js/forms.js), funções `send`, `mountForms` e `mountNewsletterAction`. A leitura de JSON devolvia um objeto vazio ao falhar. Qualquer HTTP 2xx chegava ao caminho de sucesso, que repunha o formulário ou escondia o botão.

**Reprodução funcional.** No E2E, abrir Contactos, preencher a mensagem e usar uma resposta local simulada com estado 200 e página de manutenção em HTML ao submeter. Esperado: mensagem de confirmação incerta, campos preservados e botão disponível. Observado na base: campo de mensagem limpo e classe de erro ausente. Evidência em [chrome-antes.json](chrome-antes.json), objeto `respostaInesperada`.

**Correção e nova verificação.** A confirmação exige JSON com uma mensagem textual preenchida. Erros JSON de validação e o 413 em texto preservam a resposta adequada. Os testes cobrem HTML, JSON malformado, mensagem vazia, mensagem com tipo errado e 204. A execução no Chrome repete a mesma simulação e o percurso de sucesso confirma a entrega ao SMTP de captura.

**Risco residual.** Uma resposta perdida deixa o resultado incerto. A aplicação não tem chave de idempotência para o reenvio de um pedido pelo visitante.

## MH-02 — A newsletter fica indisponível quando falha a listagem de lojas

**Gravidade média · corrigido localmente.** O formulário da capa ficava desativado se `/data/lojas.json` falhasse, ainda que configuração e serviço de inscrição estivessem disponíveis. A inscrição usa e-mail e consentimento.

**Localização e causa.** [`public/js/forms.js`](../../public/js/forms.js), `mountForms`. A configuração de comunicações e as lojas eram pedidas em conjunto. O código abortava a montagem de todos os formulários se um dos pedidos falhasse.

**Reprodução funcional.** Montar a newsletter com comunicações abertas e um serviço de lojas que responde 503. Esperado: inscrição ativa. Observado no teste anterior à correção: botão desativado. O teste em [`tests/forms-closed.mjs`](../../tests/forms-closed.mjs) falhou na base e passou com a correção.

**Correção e nova verificação.** Só os formulários abertos com seletor de lojas pedem a lista. A configuração continua a determinar se o formulário pode abrir. Contactos, candidatura e modo fechado têm cobertura adjacente na suite. A inscrição, confirmação e cancelamento normais são exercitados no E2E. A simulação do 503 da lista está no teste com DOM simulado.

**Risco residual.** Contactos e candidaturas continuam dependentes da lista de lojas quando abertos. Uma falha da configuração de comunicações continua a bloquear a abertura.

## MH-03 — A verificação de formato do currículo é superficial

**Gravidade média · currículos corrigidos a 29/12/2026 no ramo `fix/auditoria-final` · anexos da newsletter pendentes.** [`server/communications/forms.js`](../../server/communications/forms.js), `validate`, e [`public/js/forms.js`](../../public/js/forms.js), `checkCv`. O limite e a extensão são verificados, mas a validade estrutural do PDF no fluxo de CV é inferida a partir do cabeçalho. A admissão do ficheiro não garante que o operador consiga abri-lo. A validação de anexos de campanha também assenta na assinatura inicial e no tipo declarado.

**Evidência e mitigação existente.** O servidor guarda o CV no Blob privado e a rota de download exige sessão e envia como anexo. Os testes cobrem limite e assinatura básicos. Ficheiros corrompidos com estrutura parcialmente reconhecível e funcionalidades ativas ficam fora da evidência de execução desta ronda. A inspeção do folheto acrescenta verificação de fim do ficheiro e padrões de ações comuns, mantendo os limites próprios do folheto. O estado pendente exige validar o conjunto de PDFs admissíveis antes de apertar a aceitação de ficheiros.

**Correção de 29/12/2026 (currículos).** Reproduzido: um PDF cortado a meio, um ficheiro só com `%PDF-1.4` e lixo com esse cabeçalho recebiam 200 «Pedido registado». O servidor passou a exigir também `%%EOF` nos últimos 2048 bytes, com a função que o folheto já usava (`hasPdfEnd`, em [`server/content/validate.js`](../../server/content/validate.js)), e responde 400 antes de escrever no Blob ou na base. O navegador faz a mesma verificação antes de enviar e conserva os campos. Regressões em [`tests/server/forms.test.mjs`](../../tests/server/forms.test.mjs) e [`tests/forms-state.mjs`](../../tests/forms-state.mjs).

**Risco residual.** Continua a não haver garantia de que o PDF abra: um ficheiro danificado no meio, mas com o fim intacto, é aceite. Um CV com ações, JavaScript, anexos ou muitas páginas também é aceite, porque PDF legítimos do Word ou do Canva podem tê-los; recusá-los é uma decisão à parte. Os anexos da newsletter ([`server/communications/attachments.js`](../../server/communications/attachments.js)) continuam só com a verificação da assinatura inicial e do tipo declarado.

## MH-04 — Resultado incerto de COMMIT pode deixar referências sem ficheiro

**Gravidade alta · CV reproduzido sob falha controlada a 17/12 · corrigido no #38, integrado em `main` a 29/12/2026 (`11907cc`).** [`server/db.js`](../../server/db.js), `createDb`, [`server/communications/forms.js`](../../server/communications/forms.js), `submit`, e [`server/content/flyer.js`](../../server/content/flyer.js), `commitAndPublish`. Os chamadores removem a cópia nova quando a operação de base lança. Se o servidor confirmar a transação e a ligação cair antes de devolver a confirmação ao cliente, a compensação pode remover um ficheiro já referenciado por uma transação confirmada. O impacto seria perda de acesso a um currículo ou falha futura na publicação de um folheto guardado.

**Evidência e seguimento.** A leitura demonstra o mesmo caminho de compensação para falhas da operação e do COMMIT. Os testes de rollback da suite exercitam falhas controladas, mas a perda do reconhecimento depois do commit não foi demonstrada. A alteração precisa de distinguir falha inequívoca de estado incerto e reconciliar a referência antes da eliminação. Tratar como prioritário antes de mexer nestes fluxos.

**Revisão de 17/12/2026.** O caso do CV foi reproduzido com COMMIT real em PostgreSQL local e perda simulada do reconhecimento: a candidatura e o e-mail persistiram, mas o CV foi apagado. A correção e seis regressões para CV, publicação e importação entraram pelo [PR #38](https://github.com/DEVV-TGR/marco-horizonte/pull/38), independente deste PR. Não há evidência de ocorrência em produção. O diagnóstico inicial acima conserva os limites da ronda de 16/12.

**Correção e risco residual.** Com o resultado do COMMIT por confirmar, a aplicação conserva o ficheiro e responde 503. O cron só apaga ficheiros sem referência depois de uma hora e conserva-os se não conseguir consultar a base. Um ficheiro órfão pode, por isso, ficar guardado até à limpeza. Regressões em [`tests/postgres/commit-files.test.mjs`](../../tests/postgres/commit-files.test.mjs).

## MH-05 — Registos de revisão legal e operacional aguardam confirmação externa

**Gravidade média · pendente de validação.** [`conteudo/base/legal.json`](../../conteudo/base/legal.json) marca os textos públicos como aprovados e mantém quatro pendências explícitas relativas a subcontratação, correio, mapas/geocodificação e direitos de materiais. O ficheiro também distingue os prazos operacionais das cópias em caixas de correio e ficheiros descarregados. O teste de retenção do servidor só abrange dados sob controlo da aplicação. Os responsáveis devem confirmar a execução dos prazos externos e atualizar o registo quando houver evidência. A configuração e os textos aprovados foram preservados.
