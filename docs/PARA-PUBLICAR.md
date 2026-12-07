# Checklist para o lançamento definitivo do Marco Horizonte

A estrutura, os formulários e a gestão local estão implementados. A preparação para produção depende dos dados reais da empresa, da configuração de serviços externos e da validação no alojamento definitivo.

## Checklist de lançamento

O site foi publicado temporariamente em `marcohorizonte.pt`. A revisão de 5 de dezembro foi feita a partir do repositório, pois o domínio não estava acessível a partir do ambiente de revisão.

- [x] Corrigir no código os asteriscos decorativos da faixa inicial, da secção de comunidade, da newsletter e da página 404.
- [ ] Publicar a correção no alojamento atual e confirmar os quatro símbolos em Safari no iPhone e Chrome no Android.
- [ ] Confirmar as nove lojas, os horários normais e de feriados, os contactos, os mapas e os serviços. Aprovar as imagens e publicar o folheto atual com datas e lojas abrangidas.
- [ ] Aprovar a informação legal e de privacidade com os dados reais das entidades, os fornecedores, os prazos de conservação e os canais de reclamação. O ficheiro legal local ainda está em rascunho.
- [ ] Confirmar HTTPS e redirecionamentos para o domínio final, configurar o backend Python em produção e testar as contas do painel e o restauro das bases e da chave da newsletter.
- [ ] Configurar SMTP e testar a entrega dos contactos e avisos de candidatura, a confirmação e o cancelamento da newsletter e o envio de uma campanha de teste. Confirmar no painel o acesso e a eliminação de currículos com dados de teste.
- [ ] Percorrer os fluxos públicos e do painel no domínio final em telemóvel e computador. Incluir menus, pesquisa de lojas, mapa, PDF, formulários, navegação por teclado, expiração da sessão e página 404.
- [ ] Depois de aprovar a publicação definitiva, rever títulos, descrições, URLs canónicas, sitemap e robots. Remover `noindex` das páginas públicas que devem aparecer nas pesquisas.
- [ ] Definir quem mantém horários e folhetos atualizados, acompanha falhas de envio e gere incidentes e backups.

## 1. Ativar e validar os e-mails reais

- Escolher o serviço SMTP e um remetente autorizado. Configurar as credenciais no ambiente privado do servidor, nunca no JavaScript ou no Git.
- Definir `MH_MESSAGES_EMAIL` e `MH_CAREERS_EMAIL` com as caixas empresariais autorizadas. Definir `MH_TEST_EMAIL` para testes SMTP de campanhas. Os endereços fictícios são usados apenas no modo local. Configurar o e-mail público em `operator.contactEmail` no ficheiro legal para o mostrar nos Contactos.
- Configurar a autenticação do domínio do remetente com o fornecedor, incluindo SPF, DKIM e DMARC.
- Testar entrega real da mensagem, do aviso de candidatura sem anexo, da confirmação da newsletter, da campanha e do cancelamento. Confirmar os estados de falha e repetição.

O modo atual é local: uma mensagem na caixa de saída não significa que tenha sido enviada por e-mail. O transporte foi testado com um fornecedor simulado; falta a validação com o serviço contratado. A integração atual não trata automaticamente devoluções de e-mail. Para operação regular da newsletter, definir como a equipa acompanha falhas e remove endereços inválidos.

## 2. Confirmar os conteúdos das nove lojas

Validar moradas e códigos postais, contactos, horários semanais, feriados e serviços. Os dados de origem ainda têm campos por preencher e informação pública por confirmar. Escolher fotografias e aprovar a sua utilização. Publicar um folheto real aprovado, com título, datas e lojas abrangidas; não usar o exemplo como campanha comercial.

O painel permite fazer estas edições. Os conteúdos partilhados ficam no servidor e são apresentados aos visitantes após gravação.

## 3. Concluir a informação empresarial e os documentos legais

Completar a entidade responsável pelo site e por cada loja, denominação social, NIF/NIPC, sede, registos e contactos. Definir o canal de privacidade e quem responde no prazo do RGPD. Confirmar o registo de cada operador no Livro de Reclamações Eletrónico, a designação pesquisável e a gestão das notificações. Confirmar a informação de arbitragem de cada operador, incluindo eventuais adesões. O TRIAVE abrange os três concelhos das lojas, conforme o seu [âmbito territorial](https://www.triave.pt/ambito-territorial/).

Identificar alojamento, SMTP, fornecedores das caixas de correio e manutenção, países de tratamento, contratos e garantias de transferência. Preencher no ficheiro legal os textos públicos de destinatários, países e conservação. Rever as bases de licitude, as condições de mapas/pesquisa e os prazos para candidaturas, contactos e newsletter. Definir como apagar cópias nas caixas de e-mail, ficheiros descarregados e backups. Aprovar as políticas com estes dados reais. O ficheiro `public/data/legal.json` continua em rascunho; alterar uma flag não substitui a revisão do texto e da operação.

Verificar no domínio definitivo que proxy, alojamento, mapas e serviço de e-mail respeitam o inventário apresentado. Desativar medição de aberturas e reescrita de links no fornecedor de e-mail. Se forem introduzidas tecnologias que requeiram consentimento, configurar o bloqueio prévio e a gestão da escolha antes de ativar a recolha.

## 4. Preparar o alojamento de produção

- Definir o domínio e a origem pública HTTPS que serão usados nas ligações dos e-mails.
- Escolher um alojamento que execute o backend Python e disponha de armazenamento privado persistente. Uma publicação apenas estática não executa os formulários nem protege o painel.
- Preparar o processo de produção, o proxy HTTPS, os limites de pedidos, o arranque automático e a recuperação após falha. `npm run dev` destina-se ao desenvolvimento local.
- Criar contas individuais e configurar cookies seguros. Cada conta de gestão atual pode consultar comunicações e currículos. Dar contas apenas a quem esteja autorizado para todo esse acesso, ou separar as permissões antes de dar acesso a equipas com funções diferentes.
- Conservar a base de dados e a chave da newsletter fora de `public/`, com permissões restritas. Programar backups consistentes e testar o restauro das duas bases e da chave.
- Definir quem acompanha falhas de envio, caixa de pedidos, espaço em disco, atualizações e incidentes.

O backend já contém salvaguardas que bloqueiam o modo de produção sem configuração de acesso. Os novos formulários também ficam bloqueados até configurar SMTP e destinos explícitos, origem HTTPS, identificação e aprovação legal. Isso não substitui a preparação e verificação do alojamento.

## 5. Fazer a revisão final no domínio definitivo

Testar os percursos em computador e em telemóveis reais: navegação, transições, teclado, contraste, formulários, PDF, anexos, gestão, expiração de sessão, newsletter e 404. Validar o envio real e as ligações dos e-mails com a origem HTTPS definitiva.

O site ainda tem `noindex,nofollow` enquanto é uma demonstração. Após aprovação para lançamento, rever títulos e descrições, configurar URLs canónicos, sitemap e robots, e retirar essa restrição das páginas públicas que devam aparecer nos motores de pesquisa. O painel e os dados privados continuam reservados.

A ordem prática é: recolher dados e aprovações, configurar o e-mail, preparar o alojamento e executar a revisão final antes da publicação.

Consulte também [dados a pedir à empresa](DADOS-A-PEDIR-EMPRESA.md), [comunicações](COMUNICACOES.md) e [arranque do projeto](../README.md).

## Confirmações da revisão de 2 de dezembro

- Confirmar a entidade responsável pelo site e as entidades que exploram as lojas, com NIPC, sede, registo comercial e contactos efetivos. Validar o registo no Livro de Reclamações Eletrónico e a informação de resolução alternativa de litígios por entidade.
- Confirmar as condições voluntárias de trocas e devoluções em loja antes de anunciar prazos ou garantias comerciais. A página de informação legal descreve o procedimento geral e os direitos legais por falta de conformidade.
- Pedir os comprovativos de licença dos originais e autorização de publicação e transformação das imagens retocadas, bem como a autorização aplicável para as pessoas identificáveis. Rever a galeria, as fotografias de lojas e os folhetos. Substituir imagens com direitos por demonstrar antes da publicação. As licenças de bibliotecas e fontes estão em `public/assets/vendor/`.
- Validar no domínio final os pedidos feitos pela página, pelo alojamento e por quaisquer serviços injetados na publicação. Confirmar os termos e transferências de OpenStreetMap e Esri, a informação de privacidade e a ponderação da pesquisa de moradas.
- Percorrer com teclado e leitor de ecrã os formulários, a lista de lojas, o mapa e o folheto real. Rever a legibilidade, o contraste e a versão PDF acessível no conteúdo final.
