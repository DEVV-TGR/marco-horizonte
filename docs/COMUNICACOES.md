# Comunicações, candidaturas e newsletter · 23 de novembro de 2026

## Configurar o envio

1. Localmente, `npm run dev` (vercel dev) usa as variáveis do ambiente Development da Vercel; os nomes estão em `.env.example` e `docs/vercel/VARIAVEIS.md`.
2. Em testes, mantenha `MH_MAIL_MODE=local`. As mensagens são MIME reais, conservadas numa base privada, com pré-visualização e download no painel. Não há envio externo nem sucesso de entrega fictício.
3. Para SMTP real, defina `MH_MAIL_MODE=smtp`, `MH_SMTP_HOST`, `MH_SMTP_PORT`, `MH_SMTP_SECURITY` (`starttls` ou `ssl`), `MH_SMTP_USER`, `MH_SMTP_PASSWORD` e `MH_MAIL_FROM`. O fornecedor deve autorizar o remetente e configurar SPF/DKIM/DMARC no domínio.
4. Defina as caixas autorizadas em `MH_MESSAGES_EMAIL` e `MH_CAREERS_EMAIL`. Para testar campanhas com SMTP, defina `MH_TEST_EMAIL`. O modo local pode usar `caixa-local@example.test` quando falta um destino. Com SMTP, configure o destino de cada envio explicitamente.
5. Defina `MH_SITE_URL` com a origem pública HTTPS. Sem esta variável em desenvolvimento, as ligações usam a porta efetiva do servidor.
6. Preencha `MH_OPERATOR_NAME`, `MH_OPERATOR_ADDRESS`, `MH_PRIVACY_EMAIL` e a identificação/registos/entidades em `public/data/legal.json`. Reveja as políticas, fornecedores e prazos. Em produção, a ativação exige também `MH_LEGAL_READY=1`, `status: "approved"` e `productionApproved: true` no documento legal. Estas flags documentam uma revisão humana; não a substituem.
7. Use as contas individuais e as salvaguardas de HTTPS do backend existente. Reinicie o processo depois de mudar o ambiente.

Não foram enviados e-mails reais nesta implementação: não existem credenciais SMTP fornecidas. O transporte foi verificado com fornecedor simulado e a experiência foi testada com a caixa local. Use dados fictícios no ambiente de teste e uma base privada própria para produção.

## Fluxos e dados

- **Mensagens:** e-mail, categoria, mensagem, nome e loja opcionais e versão da informação de privacidade. O e-mail para a equipa inclui `Reply-To` do remetente. O painel mostra até 200 pedidos recentes, permite marcar como tratado e eliminar o pedido.
- **Candidaturas:** nome e e-mail, telefone e apresentação opcionais, várias lojas e PDF até 5 MB. Extensão, assinatura, tamanho, base64 e IDs das lojas são validados no servidor. O nome de ficheiro é normalizado para `curriculo.pdf`. O e-mail de novas candidaturas contém apenas um aviso e a referência. O PDF só pode ser descarregado no painel por sessão autenticada. Inclua eventuais cópias antigas das candidaturas na revisão de retenção das caixas de e-mail e da fila.
- **Newsletter:** consentimento não pré-selecionado e confirmação explícita por e-mail. A ligação de confirmação expira em 24 horas e só pode ser usada uma vez. Tokens aleatórios são guardados como hashes. A chave privada `newsletter.key` permite ligações de cancelamento estáveis entre campanhas. O token via fragmento é removido do endereço pelo navegador antes de qualquer submissão. Abrir uma ligação não altera a subscrição; o visitante confirma a ação num botão. O cancelamento continua disponível mesmo que a configuração de envio seja desativada.
- **Campanhas:** texto simples, assunto, ligação opcional para o folheto atualizado, rodapé com identidade e cancelamento pessoal. Só recebem campanhas as inscrições confirmadas; a fila volta a verificar a subscrição antes de enviar. Um rascunho só pode ser enviado uma vez, prevenindo duplicação por duplo clique. O envio de teste vai apenas para `MH_TEST_EMAIL`.
- **Fila:** transações SQLite garantem que um pedido guardado tem o seu envio registado. Um worker envia um e-mail de cada vez, fora do pedido HTTP, com TLS e timeouts. Falhas ficam disponíveis para repetição manual; envios interrompidos ficam em estado incerto e exigem confirmação no fornecedor. O identificador de mensagem é conservado numa repetição. O site não processa bounces nem garante entrega na caixa de entrada.

Não há importação automática de contactos, partilha de destinatários por CC/BCC, píxeis de abertura, rastreio de cliques ou opt-in implícito em candidaturas/contactos.

## Acesso e conservação

As bases `content.sqlite3` e `communications.sqlite3` e a chave ficam por defeito em `.runtime/`, fora de `public/` e ignoradas pelo Git. Configure uma pasta privada durável através de `MH_DATA_DIR` no alojamento. Os endpoints de mensagens administrativas, currículos, pré-visualizações, envios e downloads exigem sessão. As mutações são JSON da mesma origem, sem CORS permissivo. O honeypot e um limite de 10 pedidos por 10 minutos/IP reduzem abuso; os contadores usam identificadores salteados em memória, sem gravar IPs na base.

Prazos implementados, propostos e sujeitos a confirmação do operador:

| Dados | Prazo no servidor |
| --- | --- |
| Pedidos e currículos | 180 dias, ou eliminação manual anterior |
| Newsletter por confirmar | Até 48 horas; token expira em 24 horas |
| Newsletter ativa | Enquanto ativa |
| Cancelamentos e prova de consentimento | 90 dias após retirada |
| Caixa de saída local, falhas e histórico | 7 dias; fila pendente preservada |

A limpeza corre ao arrancar e de hora a hora enquanto o servidor funciona. O conteúdo MIME de um e-mail aceite pelo SMTP é removido imediatamente da fila. Eliminar um pedido elimina também o currículo e os envios associados ainda guardados no servidor. As cópias já recebidas em caixas de e-mail e os backups dependem de procedimentos próprios da equipa. A remoção lógica de SQLite não é uma garantia de eliminação forense do disco/WAL/backups.

O comando antigo `--backup-content` cobre apenas a base de conteúdos. Para comunicações, faça uma cópia SQLite consistente com a API de backup ou pare o processo antes de copiar a base; conserve `newsletter.key` em conjunto, com controlo de acesso. Nunca disponibilize backups em `public/` ou na pasta de recursos.

## Livro de Reclamações e fontes

O novo formulário é um canal complementar. Foi mantido o acesso visível ao Livro de Reclamações Eletrónico, incluindo nas novas páginas e na 404. Confirme o registo das entidades exploradoras e a ligação aplicável às lojas.

Fontes oficiais consultadas em 2 de novembro de 2026:

- [Portaria n.º 201-A/2017 — artigo 11.º, n.º 3, acesso visível na página de entrada](https://diariodarepublica.pt/dr/detalhe/portaria/201-a-2017-107614162).
- [ASAE — Livro de Reclamações](https://www.asae.gov.pt/reclamacoes-e-denuncias/livro-de-reclamacoes/linha-de-atendimento-apoio-ao-livro-de-reclamacoes-eletronico.aspx).
- [CNPD — consentimento informado, específico e revogável](https://www.cnpd.pt/organizacoes/areas-tematicas/consentimento/).
- [CNPD — comunicações promocionais e cookies](https://www.cnpd.pt/comunicacao-publica/noticias/comunicacoes-promocionais-nao-solicitadas-e-cookies-destacados-em-conferencia-de-marketing-direto/).
- [Lei n.º 41/2004 — texto consolidado](https://diariodarepublica.pt/dr/legislacao-consolidada/lei/2004-106523049).

A informação empresarial em falta, o enquadramento dos serviços externos já existentes e os contratos/transferências do fornecedor SMTP não foram inventados nem certificados. As políticas continuam identificadas como rascunho até revisão pelo operador.
