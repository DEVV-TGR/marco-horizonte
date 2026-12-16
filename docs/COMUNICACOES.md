# Comunicações, candidaturas e newsletter

Guia atual do backend Node na Vercel. Configuração: [VARIAVEIS.md](vercel/VARIAVEIS.md). Segurança: [SEGURANCA.md](vercel/SEGURANCA.md). Operação: [OPERACAO.md](vercel/OPERACAO.md).

## Configurar o envio

1. Configure as variáveis na Vercel, separadas por ambiente. `npm run dev` lê Development e usa o ramo `dev` do Neon e os stores de testes. Não há ficheiro de configuração local obrigatório.
2. Em Development e Preview use `MH_MAIL_MODE=local`. O painel mostra o MIME, permite pré-visualização e download `.eml`; as ligações de confirmação podem ser abertas nessa pré-visualização. Nenhum e-mail sai.
3. O SMTP real precisa de `MH_MAIL_MODE`, `MH_SMTP_HOST`, `MH_SMTP_PORT`, `MH_SMTP_SECURITY`, `MH_SMTP_USER`, `MH_SMTP_PASSWORD` e `MH_MAIL_FROM`. O transporte exige TLS, por SSL direto ou STARTTLS, com certificado verificado.
4. Configure destinos autorizados em `MH_MESSAGES_EMAIL`, `MH_CAREERS_EMAIL` e `MH_TEST_EMAIL`. Fora do modo de teste local não há destino fictício de substituição.
5. A origem vem de `MH_SITE_URL` em produção, dos domínios da Vercel na preview e, por omissão, de `http://localhost:3000` em desenvolvimento. Use o domínio do ambiente nas ligações.
6. Configure `MH_OPERATOR_NAME`, `MH_OPERATOR_ADDRESS` e `MH_PRIVACY_EMAIL`. Complete e reveja `conteudo/base/legal.json`, os fornecedores e as políticas. Produção exige `MH_LEGAL_READY=1` e documento legal aprovado antes de aceitar formulários e campanhas reais.
7. Um envio **interno de teste** de campanha pode ocorrer com o legal em rascunho: em produção exige SMTP configurado e vai apenas para `MH_TEST_EMAIL`. A campanha permanece em rascunho. Isto não abre os formulários nem permite uma campanha real.

A mudança de variáveis na Vercel exige novo deploy para afetar as funções publicadas; reinicie `npm run dev` para atualizar o processo local. A Tarefa 13 inclui o teste real do SMTP na Preview, receção e cabeçalhos SPF/DKIM, seguido de reposição do modo local. Os testes automáticos usam transportes simulados e um servidor SMTP local; não comprovam entrega na caixa de entrada pelo fornecedor contratado.

## Fluxos e dados

- **Mensagens:** e-mail, categoria, mensagem, nome e lojas nos termos do formulário. O e-mail para a equipa inclui `Reply-To`; a versão da informação de privacidade acompanha o pedido.
- **Candidaturas:** nome e e-mail, telefone e apresentação opcionais, várias lojas e currículo PDF até **4 MB**, por `multipart/form-data`. O CV fica no Blob privado, com nome de download `curriculo.pdf`; o aviso por e-mail contém apenas a referência. O download exige sessão do painel.
- **Newsletter:** consentimento separado, confirmação por ligação de utilização única com validade de 24 h e cancelamento disponível mesmo com os formulários fechados. A base guarda hashes dos tokens. `MH_NEWSLETTER_KEY` produz os links estáveis de cancelamento; a chave de produção não se roda sem plano, porque invalidaria as ligações já enviadas.
- **Campanhas:** texto simples escrito no painel (sai em texto e em HTML), assunto, ligação opcional ao folheto, rodapé do operador e cancelamento pessoal. Só vão para subscritores confirmados; a fila volta a verificar a subscrição antes de enviar. Um rascunho enviado não volta a ser editável.
- **Fila:** pedidos e envios ficam transacionados no Postgres. `waitUntil` despacha depois da resposta; o cron retoma o que sobrar. A reclamação atómica de cada envio impede que dois workers peguem na mesma linha. A reconciliação do estado das campanhas coordena cancelamentos e retries concorrentes com locks por campanha.
- **Formato dos e-mails:** todos saem em texto e em HTML (`multipart/alternative`), com o mesmo conteúdo; o texto é o que as regras e os testes comparam. O modelo está em `server/communications/template.js`. As imagens ficam em `public/assets/email/` com nomes estáveis, porque os e-mails já enviados continuam a pedi-las; não se renomeiam nem se apagam. Nas pré-visualizações protegidas da Vercel as imagens não carregam no Gmail (o endereço exige sessão); em produção carregam.

Não há importação automática de contactos, partilha de destinatários por CC/BCC, píxeis de abertura ou rastreio de cliques. O modo de conteúdo do navegador antigo permanece apenas como compatibilidade do frontend; a função publica sempre conteúdo partilhado.

## Estados e repetição

- `local`: mensagem de teste, não enviada.
- `queued` / `sending`: em fila / em curso.
- `sent`: aceite pelo SMTP; não garante entrega na caixa de entrada.
- `failed`: falha confirmada; pode ser repetida manualmente no painel.
- `uncertain`: não é possível confirmar ou excluir a entrega; verificar no fornecedor, nunca repetir automaticamente ou pelo botão de retry.
- `cancelled`: envio de campanha cancelado antes de sair.

Queda depois de começar a transmissão sem confirmação inequívoca fica `uncertain`. Um envio interrompido há mais de 15 minutos é marcado dessa forma pelo cron. A integração não gere automaticamente bounces; a equipa tem de acompanhar falhas e endereços inválidos. Um SMTP que já está em curso pode terminar mesmo se o subscritor cancelar entretanto.

## Acesso e conservação

O painel e as APIs de pedidos, CV, MIME e campanhas exigem sessão. Escritas JSON só aceitam origens permitidas; multipart exige também `Origin` presente. Honeypot e limite de 10 pedidos/10 min por IP reduzem abuso. Os contadores persistem no Postgres com uma chave HMAC, sem guardar o IP em claro.

Prazos implementados:

- Pedidos e CV: 180 dias, ou eliminação manual anterior.
- Inscrições pendentes: apagadas 24 h depois de a ligação de confirmação expirar.
- Subscritores ativos: enquanto ativos; cancelados: 90 dias após retirada.
- Histórico de e-mails: 7 dias, exceto `queued` e `sending`. O MIME aceite pelo SMTP é retirado imediatamente.

A retenção corre no cron horário **só em produção**, antes do SMTP. A chamada exige `CRON_SECRET`; sem ele não toca na base. Cada regra falhada é isolada e devolve erro ao operador. Os CV são apagados do Blob antes dos pedidos; falhas individuais não bloqueiam os restantes. Uma falha geral tem orçamento de chamadas/tempo e mantém os ficheiros por verificar para a próxima execução.

Apagar histórico de falhas de campanhas conserva apenas `campaigns.had_purged_failure`, sem destinatário, MIME ou datas do envio, para não transformar um resultado falhado em sucesso. Isto exige a migração `0002_falhas_campanha`.

Eliminar um pedido elimina o CV e os e-mails ligados ainda guardados. Cópias recebidas por e-mail, downloads e backups exigem procedimentos próprios. Os ramos de backup do Neon não copiam os ficheiros do Blob e não são limpos pelo cron. Procedimentos e limites: [Operação](vercel/OPERACAO.md).

## Informação empresarial e reclamações

O formulário é um canal complementar ao Livro de Reclamações. Mantêm-se o acesso destacado ao portal e as pendências de identificação dos operadores, registos, fornecedores e revisão das políticas. A fonte pública é `conteudo/base/legal.json`, servida como `/data/legal.json`; não coloque aí contas, contratos privados ou segredos.

As fontes e decisões de enquadramento já registadas estão em [ENQUADRAMENTO-LEGAL.md](ENQUADRAMENTO-LEGAL.md). Esta atualização descreve a implementação técnica; não aprova a informação legal nem abre o serviço ao público.

## Ligação para o folheto

Uma campanha com «Incluir ligação para o folheto no site» só segue, no teste ou no envio real, se o site tiver um folheto em vigor (espaços 1 ou 2, data de Lisboa). A verificação usa o snapshot publicado, que é o que o site lê, e não a base de dados; se não for possível lê-lo, o envio com ligação é recusado e os restantes seguem. As promoções especiais não contam. Sem folheto em vigor, o envio é recusado antes de criar e-mails; num rascunho novo, a opção só vem marcada quando há folheto em vigor.

## Anexos de campanhas

O editor aceita até três ficheiros PDF, PNG ou JPG, com um máximo de 2 MiB no total. Os anexos seguem como ficheiros no e-mail de teste e no envio da campanha. O painel permite preservar ou retirar os anexos ao editar um rascunho. Em modo local, o ficheiro `.eml` inclui os anexos.

O Blob privado guarda cada ficheiro uma vez. O Postgres guarda os metadados e as referências de cada envio, incluindo as dos testes de rascunhos que entretanto foram editados. As referências de envios concluídos são libertadas; o cron remove ficheiros sem referências após uma hora. Enquanto uma campanha ou um envio conservado referenciar um ficheiro, o cron preserva-o.
