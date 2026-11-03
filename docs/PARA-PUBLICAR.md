# O que falta para publicar o Marco Horizonte

A estrutura, os formulários e a gestão local estão implementados. A preparação para produção depende dos dados reais da empresa, da configuração de serviços externos e da validação no alojamento definitivo.

## 1. Ativar e validar os e-mails reais

- Escolher o serviço SMTP e um remetente autorizado. Configurar as credenciais no ambiente privado do servidor, nunca no JavaScript ou no Git.
- Criar os dois destinatários definitivos: contacto dos clientes e recrutamento. Por agora ambos apontam para `mrpuple4@gmail.com`.
- Configurar a autenticação do domínio do remetente com o fornecedor, incluindo SPF, DKIM e DMARC.
- Testar entrega real da mensagem, do currículo em anexo, da confirmação da newsletter, da campanha e do cancelamento. Confirmar os estados de falha e repetição.

O modo atual é local: uma mensagem na caixa de saída não significa que tenha sido enviada por e-mail. O transporte foi testado com um fornecedor simulado; falta a validação com o serviço contratado. A integração atual não trata automaticamente devoluções de e-mail. Para operação regular da newsletter, definir como a equipa acompanha falhas e remove endereços inválidos.

## 2. Confirmar os conteúdos das nove lojas

Validar moradas e códigos postais, contactos, horários semanais, feriados e serviços. Os dados de origem ainda têm campos por preencher e informação pública por confirmar. Escolher fotografias e aprovar a sua utilização. Publicar um folheto real aprovado, com título, datas e lojas abrangidas; não usar o exemplo como campanha comercial.

O painel permite fazer estas edições. Os conteúdos partilhados ficam no servidor e são apresentados aos visitantes após gravação.

## 3. Concluir a informação empresarial e os documentos legais

Completar a entidade responsável pelo site e por cada loja, denominação social, NIF/NIPC, sede, registos e contactos. Confirmar o canal de privacidade, o registo e as ligações do Livro de Reclamações, as entidades RAL aplicáveis e os responsáveis internos por mensagens, candidaturas e pedidos de direitos.

Identificar alojamento e fornecedor de e-mail, países de tratamento, contratos e eventual transferência de dados. Rever as bases e os prazos propostos para candidaturas, contactos e newsletter, incluindo a eliminação das cópias recebidas por e-mail e dos backups. Aprovar as políticas com estes dados reais. O ficheiro `public/data/legal.json` continua em rascunho; alterar uma flag não substitui a revisão do texto e da operação.

Não é necessário inventar cookies de marketing para ter uma newsletter. O site atual não usa rastreio publicitário ou medição de aberturas. Se esses serviços forem introduzidos, avaliar e implementar previamente a gestão de consentimento adequada.

## 4. Preparar o alojamento de produção

- Definir o domínio e a origem pública HTTPS que serão usados nas ligações dos e-mails.
- Escolher um alojamento que execute o backend Python e disponha de armazenamento privado persistente. Uma publicação apenas estática não executa os formulários nem protege o painel.
- Preparar o processo de produção, o proxy HTTPS, os limites de pedidos, o arranque automático e a recuperação após falha. `npm run dev` destina-se ao desenvolvimento local.
- Criar contas individuais para a equipa, revogar a conta de demonstração no ambiente público e configurar cookies seguros.
- Conservar a base de dados e a chave da newsletter fora de `public/`, com permissões restritas. Programar backups consistentes e testar o restauro das duas bases e da chave.
- Definir quem acompanha falhas de envio, caixa de pedidos, espaço em disco, atualizações e incidentes.

O backend já contém salvaguardas que bloqueiam o modo de produção sem configuração de acesso. Os novos formulários também ficam bloqueados até configurar SMTP, origem HTTPS, identificação e aprovação legal. Isso não substitui a preparação e verificação do alojamento.

## 5. Fazer a revisão final no domínio definitivo

Testar os percursos em computador e em telemóveis reais: navegação, transições, teclado, contraste, formulários, PDF, anexos, gestão, expiração de sessão, newsletter e 404. Validar o envio real e as ligações dos e-mails com a origem HTTPS definitiva.

O site ainda tem `noindex,nofollow` enquanto é uma demonstração. Após aprovação para lançamento, rever títulos e descrições, configurar URLs canónicos, sitemap e robots, e retirar essa restrição das páginas públicas que devam aparecer nos motores de pesquisa. O painel e os dados privados continuam reservados.

A ordem prática é: recolher dados e aprovações, configurar o e-mail, preparar o alojamento e executar a revisão final antes da publicação.

Consulte também [dados a pedir à empresa](DADOS-A-PEDIR-EMPRESA.md), [comunicações](COMUNICACOES.md) e [arranque do projeto](../README.md).
