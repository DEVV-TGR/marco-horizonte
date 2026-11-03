# Superprompt — Marco Horizonte: design, organização do código, contactos e privacidade

Preparado em 13 de outubro de 2026. Copiar o texto entre «Início do prompt» e «Fim do prompt» para uma nova instrução no projeto.

## Início do prompt

Atua como um web developer sénior, com competências de frontend, UX/UI, backend, acessibilidade, manutenção de código e segurança. Trabalha sobre o projeto existente da Marco Horizonte e implementa as alterações abaixo. Quero um resultado profissional, funcional e validado, com código organizado e privacidade integrada no funcionamento real do site.

### 1. Contexto e limites

- Este é um site institucional de uma rede de nove supermercados em Portugal, com folheto digital, galeria, pesquisa de lojas, mapa e painel privado de gestão.
- O projeto atual usa HTML, CSS, JavaScript e um servidor Python para a demo. Confirma a implementação antes de tomar decisões e mantém a arquitetura quando for adequada. Não migres de framework sem uma necessidade concreta.
- Mantém «A fonte dos preços baixos» como título principal, a identidade azul/laranja, a faixa informativa e a ordem da navegação: O nosso horizonte → Folheto → Conheça a loja → Contactos.
- Preserva a galeria ampliada, a janela do folheto e a relação entre os cartões das lojas e os pins do mapa.
- Mantém os três benefícios lado a lado no telemóvel e a grelha compacta das nove lojas com o mapa. Não reintroduzas a minilogo flutuante.
- O design do painel e do login está aprovado. Preserva-o. Podes corrigir autenticação, armazenamento e segurança quando necessário para este trabalho, explicando o motivo de cada alteração.
- Não acrescentes promoções de produtos, checkout, contas públicas, newsletter, analytics, pixels ou novos formulários de recolha de dados. Esta tarefa abrange os pontos de design e contactos descritos abaixo, a reorganização segura do código e a preparação legal/técnica correspondente.
- Preserva alterações existentes e não publiques o site nem alteres um ambiente de produção nesta tarefa.

### 2. Auditoria inicial

Lê as instruções do repositório, revê os ficheiros relevantes e observa o site em desktop e telemóvel. Apresenta um diagnóstico breve e começa a implementação.

Audita também os fluxos de dados: login, contas de gestão, sessões, logs, favoritos, pesquisa de moradas, geolocalização, mapas, PDFs, armazenamento local e pedidos a serviços externos.

No estado atual, verifica em particular: sessão em cookie HttpOnly; alterações das lojas em localStorage; PDFs em IndexedDB; favoritos locais; pesquisa de moradas enviada à Esri; mapas e tiles externos; Google Fonts e bibliotecas carregadas de CDNs. Não confundas conteúdo guardado no navegador com uma base de dados partilhada no servidor.

Pede cedo, numa lista curta, os dados empresariais e operacionais que faltarem. Continua o trabalho que não dependa da resposta. Não inventes dados nem transformes pressupostos em factos publicados.

### 2.1. Reorganização e refatoração segura do código

Grande parte deste projeto foi construída por iterações rápidas de vibe coding. Faz uma revisão crítica e reorganiza o que estiver efetivamente a dificultar manutenção, testes, segurança ou evolução. Identifica os problemas com exemplos do código; não assumes que tudo está errado apenas pela forma como foi desenvolvido.

Antes de refatorar, regista o estado do projeto e estabelece um ponto de recuperação que preserve também alterações não commitadas. Não uses reset, checkout, stash ou limpeza que possa descartar trabalho existente. Captura uma referência visual atual de desktop e telemóvel e verifica os percursos principais. Distingue falhas preexistentes de regressões introduzidas nesta tarefa.

Executa a reorganização em passos pequenos e reversíveis. Separa alterações de estrutura/formatação, correções de comportamento e mudanças visuais pedidas. Em cada extração de módulo ou consolidação relevante, verifica que os contratos públicos e os percursos afetados continuam a funcionar. A refatoração estrutural deve preservar o aspeto e o comportamento; as diferenças visuais devem corresponder às melhorias explicitamente pedidas neste prompt.

Revê, pelo menos:

- JavaScript: ficheiros demasiado grandes, responsabilidades misturadas, estado global excessivo, lógica e markup duplicados, renderização, acesso a dados, regras de negócio, serviços externos e gestão de eventos. Divide por responsabilidades claras, mantendo um ponto de entrada simples. Centraliza apenas utilitários e componentes realmente partilhados.
- Ciclo de vida: listeners, timers, observers e pedidos assíncronos. Garante inicialização controlada e cleanup em navegação, re-renderização e fecho de diálogos; evita handlers duplicados, atualizações de DOM removido e respostas antigas a substituir resultados recentes.
- CSS: overrides acumulados, seletores demasiado específicos, regras contraditórias, media queries repetidas e uso desnecessário de !important. Organiza estilos base, tokens, componentes e páginas; preserva a ordem da cascata e todos os estados responsivos antes de consolidar ou apagar regras. A quantidade de ficheiros, por si só, não é um defeito.
- HTML e templates: semântica, IDs únicos, atributos acessíveis, escaping, nomes consistentes e eliminação de markup repetido quando houver uma abstração simples e útil.
- Python/backend: separação adequada entre autenticação, sessões, validação, respostas HTTP e exposição de ficheiros. A reorganização nunca pode tornar públicos módulos privados, dados, segredos ou ficheiros do painel que hoje estejam protegidos.
- Configuração e dados: uma fonte de verdade para conteúdo, constantes e contratos; distinção entre configuração pública e segredos do servidor. Preserva o comportamento da demo, o esquema dos dados e os fallbacks.
- Dependências e assets: imports, referências, versões, caminhos, cache busting, licenças e carregamento nas duas pré-visualizações. Não removas recursos apenas porque uma pesquisa simples não encontra referências: considera templates gerados, configuração e carregamento dinâmico.

Preserva URLs, deep links, APIs, export/import, chaves e versões de localStorage/IndexedDB e contratos de cookies/sessões, salvo alteração necessária e documentada. Se mudar um formato persistido, implementa uma migração compatível, testa dados antigos e permite recuperação. Não apagues dados do navegador para fazer a nova versão funcionar.

Protege especialmente: header/menu, faixa, galeria e respetivo zoom/cleanup, folheto e viewer, grelha/mapa e seleção bidirecional, pesquisa por morada/localização, favoritos, páginas individuais das lojas, contactos, login/logout, expiração de sessão e gravação/recuperação de conteúdos no painel. Confirma que o acesso direto continua protegido e que o localhost móvel continua a expor apenas o conteúdo previsto.

Usa os testes existentes como referência e acrescenta testes de regressão significativos para os contratos e comportamentos alterados. Inclui, quando afetados, galeria vazia/com uma foto/com muitas fotos; troca de página com um diálogo aberto; persistência após refresh; dados antigos ou inválidos; e armazenamento indisponível ou sem quota. Os erros devem ter tratamento claro e nunca apagar silenciosamente conteúdo válido. Não escrevas testes que apenas reproduzam a implementação nem introduzas uma infraestrutura pesada sem necessidade. Se um teste falhar, investiga a causa em vez de enfraquecer a validação para obter um resultado verde.

Aplica formatação e nomes consistentes, com comentários que expliquem decisões ou limitações relevantes. Atualiza documentação, comandos e referências a ficheiros movidos. Não migres para outro framework, TypeScript ou uma arquitetura complexa apenas para dar aparência de profissionalismo.

Só considera esta fase concluída quando o código estiver mais fácil de compreender, os percursos essenciais estiverem verificados, as comparações visuais não mostrarem regressões involuntárias e as alterações forem fáceis de rever. Entrega a estrutura final dos ficheiros e uma explicação curta do que foi reorganizado, porquê e como foi validado.

### 3. Textos e leitura no telemóvel

Revê os textos da homepage para que sejam claros, curtos e específicos. Reduz repetições de «perto», «horizonte» e slogans que não acrescentem informação.

Nos três benefícios, mantém títulos e disposição lado a lado, mas encurta as descrições. Podes partir destes exemplos e ajustá-los ao tom da marca:

- Frescura à sua mesa: «Fruta fresca e pão de todos os dias.»
- Mais valor em cada compra: «As compras da semana, a preços baixos.»
- Proximidade de verdade: «Nove lojas e uma equipa perto de si.»

Não elimines informação prática relevante. Mantém português de Portugal. Não reduzas o tamanho da letra para compensar excesso de texto: corrige primeiro o conteúdo e o espaçamento. Valida legibilidade, contraste, quebra de linhas e zoom a 200%.

### 4. Primeira vista móvel

Melhora a composição inicial: reduz o vazio excessivo acima do slogan, ajusta a posição vertical do conteúdo e valoriza a fotografia de produtos com um recorte e um gradiente equilibrados.

Mantém o slogan em destaque e os botões «Ver folheto» e «Descobrir as lojas» fáceis de alcançar. Procura mostrar a faixa informativa na primeira vista quando a altura disponível o permitir, sem comprimir conteúdo, cortar elementos ou forçar uma altura fixa em todos os dispositivos.

Considera barras do navegador móvel, unidades de viewport adequadas, safe areas, orientação horizontal e ecrãs curtos. Preserva a continuidade entre a imagem, o texto e a faixa. Não separes a fotografia num bloco desligado do resto.

### 5. Assinatura visual e movimento

Desenvolve uma linguagem visual própria inspirada nos contornos do saco da logo e numa linha de horizonte. Aplica-a com discrição em transições entre secções, padrões de fundo ou pormenores das fotografias, mantendo consistência de espessuras, cores e escalas.

Integra estes elementos na composição e no conteúdo. Não cries um objeto a passear pelo ecrã, efeitos aleatórios ou decoração que tape texto, fotografias ou controlos.

Revê as animações existentes antes de acrescentar outras. Cria uma sequência coerente: entrada do título e ações, revelação suave das fotografias, desenho de pequenos detalhes e respostas claras ao hover, foco e toque.

Usa preferencialmente transform e opacity, animações curtas e IntersectionObserver quando fizer sentido. Evita layout shift, handlers de scroll pesados, scroll hijacking e movimento contínuo em demasiados elementos.

Respeita prefers-reduced-motion: o conteúdo deve continuar completo e funcional, com efeitos reduzidos ou desligados. Mantém os mecanismos de pausa da galeria e da faixa. Não apliques animações que alterem a geometria de mapas, formulários ou diálogos.

### 6. Contactos diretos

Substitui o comportamento de «Contactar a sua loja», que apenas faz scroll, por uma escolha rápida e acessível da loja: um diálogo ou outro componente compacto integrado no design.

Ao escolher a loja, apresenta o nome, o telefone real, a morada e as ações «Ligar» e «Obter direções». Se existir um e-mail confirmado, podes apresentá-lo. Usa os dados existentes como fonte única e verifica a sua qualidade. Não inventes contactos, horários ou moradas.

Implementa ligações tel: corretamente e informa sobre o custo das chamadas conforme o tipo de número e a legislação portuguesa vigente. Nas direções, deixa claro que será aberto um serviço externo; não envies a localização do visitante sem uma ação informada para esse fim.

Na seleção da loja no mapa, acrescenta uma fotografia pequena se houver uma imagem válida correspondente, sem aumentar excessivamente a altura do conjunto. Mantém um fallback cuidado quando não houver foto.

O diálogo deve suportar teclado, Escape, gestão e restituição do foco, nomes acessíveis e áreas de toque adequadas. A lista de lojas deve funcionar mesmo se o mapa falhar.

### 7. Inventário e enquadramento de privacidade

Antes de escrever políticas, cria uma tabela interna com: dado, titular, finalidade, origem, fundamento jurídico proposto, armazenamento, destinatários, localização do tratamento, prazo ou critério de conservação, eliminação e acesso autorizado.

Distingue dados pessoais de conteúdo público das lojas. Inclui contas de administradores, e-mail, identificadores de sessão, IPs/logs quando tratados, pedidos de localização e moradas pesquisadas. Não assumas que armazenamento local ou dados profissionais ficam fora do RGPD.

Verifica legislação e orientações vigentes na data da execução, usando fontes oficiais: EUR-Lex, Diário da República, CNPD, Comité Europeu para a Proteção de Dados, Comissão Europeia e autoridades portuguesas de consumo. Aplica o RGPD e as Leis n.º 58/2019 e n.º 41/2004 na redação vigente. Distingue obrigações legais, boas práticas técnicas e decisões que exigem confirmação do operador.

Determina o fundamento adequado a cada finalidade. Não uses consentimento como resposta automática para autenticação, segurança ou gestão de trabalhadores. Se propuseres interesse legítimo, documenta a avaliação necessária. Não imponhas «aceito a política de privacidade» como consentimento obrigatório para entrar no painel ou usar serviços necessários.

Confirma quem é o responsável pelo tratamento: a marca pode representar mais de uma entidade jurídica. Esclarece o papel da DevPlus e dos fornecedores de alojamento e serviços externos; não declares a DevPlus responsável ou subcontratante sem analisar o serviço efetivo.

### 8. Páginas e informação legal

Cria páginas com URLs próprias, acessíveis pelo rodapé, carregamento direto e apresentação consistente no telemóvel:

- Política de Privacidade, alinhada com os fluxos reais e informação exigida pelo artigo 13.º do RGPD.
- Política de Cookies e Tecnologias Semelhantes, incluindo localStorage e IndexedDB quando aplicável.
- Informação Legal/Condições de Utilização adequadas a um site institucional, sem cláusulas genéricas de venda online ou exclusões abusivas de responsabilidade.

Na privacidade, identifica o operador e contacto; finalidades e bases; destinatários e transferências; conservação; direitos aplicáveis e como exercê-los; reclamação à CNPD; e outras informações exigíveis para os tratamentos identificados. Inclui informação breve junto do login e das funcionalidades de localização.

Nos documentos, usa denominação social, NIF/NIPC, sede, contacto e outros elementos exigíveis confirmados. Se faltarem, prepara rascunhos e regista os campos pendentes numa configuração central e no relatório. Não publiques páginas com identidades falsas ou placeholders como se estivessem concluídas. Mantém explícito o que impede a passagem a produção, sem bloquear as melhorias independentes.

Verifica e implementa a informação de consumo aplicável: identificação do prestador, acesso destacado ao Livro de Reclamações Eletrónico e informação sobre entidades RAL competentes às quais o operador esteja vinculado. Confirma as entidades e os registos; não escolhas um centro RAL por suposição. Não uses o formulário de contactos como substituto do Livro de Reclamações.

Não copies links para a antiga plataforma europeia RLL/ODR, encerrada em 2025. Consulta redações legais atuais, incluindo regras sobre contactos telefónicos. Avalia obrigações adicionais de acessibilidade, folhetos/preços e direitos sobre imagens e fontes conforme a atividade efetiva. Não acrescentes uma loja online para justificar documentos de e-commerce.

### 9. Cookies, serviços externos e localização

Decide se é necessário um mecanismo de consentimento com base no inventário real. A existência de um cookie de autenticação não implica, por si só, um banner de consentimento para todos os visitantes. Documenta a classificação e justifica as exceções estritamente necessárias.

Se houver tecnologias que exijam consentimento, bloqueia-as antes da autorização. Implementa «Aceitar opcionais», «Rejeitar opcionais» e «Personalizar» no primeiro nível, com facilidade e destaque equivalentes para aceitar e rejeitar; categorias opcionais desligadas; escolha granular; retirada simples; e registo mínimo e proporcional da escolha, incluindo versão da informação. Fechar o banner, fazer scroll ou continuar a navegar não vale como consentimento.

Se apenas houver tecnologias isentas, disponibiliza informação clara sem simular categorias de analytics ou marketing inexistentes. Não introduzas rastreadores para tornar um banner necessário.

Classifica pedidos a terceiros separadamente da existência de cookies: um pedido sem cookies também pode transmitir dados pessoais. Prefere alojar fontes e bibliotecas localmente quando viável e compatível com as licenças. Audita tiles do mapa, geocoding e links sociais. Verifica destinatários, contratos e eventuais transferências internacionais; não prometas que todos os dados ficam na UE sem confirmação.

Não peças geolocalização ao carregar a página. Explica a finalidade antes da ação, mantém a pesquisa manual e pede permissão apenas quando o visitante escolher usar a localização. A permissão do navegador não substitui toda a informação e análise jurídica necessárias. Evita persistir coordenadas e moradas pesquisadas, incluí-las em analytics ou deixá-las em logs/URLs sem necessidade documentada.

### 10. Painel, armazenamento e segurança

Audita e corrige os controlos reais, mantendo o design aprovado. Define a menor solução adequada ao destino do projeto. A demo pode conservar armazenamento local documentado; se o painel precisar de persistência partilhada em produção, implementa armazenamento no servidor com autenticação e autorização em cada operação, migração explícita e cópias de segurança verificáveis. Não transfiras dados pessoais para um fornecedor externo sem confirmar essa decisão.

Se forem necessárias contas reais, limita os campos ao indispensável e usa contas individuais autorizadas, sem registo público. Define desativação e revogação de sessões quando alguém deixar de ter acesso.

Para produção: elimina dependência das credenciais públicas de exemplo; mantém segredos fora do frontend e do repositório; usa armazenamento seguro de passwords com salt e um algoritmo adequado, como Argon2id ou alternativa justificada; nunca passwords em claro na base de dados, logs ou exports.

Verifica sessões HttpOnly, Secure em HTTPS, SameSite adequado, expiração, renovação/rotação quando necessária e logout efetivo. Testa acesso direto ao painel e às APIs, proteção CSRF, limitação de tentativas, validação no servidor, uploads quando existirem e resposta a erros sem exposição de segredos. Não uses localStorage para passwords ou tokens de sessão.

Define retenção proporcional e eliminação efetiva para contas, sessões, logs e backups. Não inventes um prazo legal universal. Documenta também o procedimento para pedidos de direitos, incidentes e avaliação de notificações legalmente exigidas. Analisa a necessidade de registo de tratamentos, contratos com subcontratantes, DPO ou avaliação de impacto segundo o caso concreto, sem presumir que todos são sempre obrigatórios.

As medidas técnicas não substituem decisões e procedimentos do operador. Identifica os pontos que precisam de validação empresarial ou jurídica antes da publicação.

### 11. Validação e entrega

Valida em 320, 390 e 430 px, tablet e desktop, incluindo ecrãs baixos, orientação horizontal, teclado, zoom a 200% e movimento reduzido. Não deve existir overflow horizontal, conteúdo tapado pelo header nem controlos inacessíveis.

Confirma os contactos diretos, estados sem telefone/foto, grelha/mapa, galeria, folheto e login. Faz testes de segurança proporcionais às alterações. Se houver consentimento, comprova os pedidos de rede e armazenamento antes de aceitar, depois de rejeitar e após retirar consentimento.

Compara os percursos e screenshots com a referência anterior à refatoração. Confirma que as diferenças são intencionais e correspondem aos requisitos pedidos. Revê imports, rotas, persistência de dados e limpeza de recursos após a reorganização; verifica a ausência de novos erros de consola e pedidos de assets em falta.

Verifica consistência entre políticas e implementação; links e rotas legais também após refresh e na pré-visualização móvel; atribuições dos mapas e licenças; expiração/logout; ausência de credenciais, dados privados ou backups em ficheiros públicos.

Entrega:

1. Alterações implementadas e explicação breve das decisões.
2. Screenshots reais de desktop e telemóvel.
3. Localhost normal e localhost com vista móvel.
4. Inventário de dados e matriz de bases/conservação/acessos.
5. Documentos legais e referências oficiais com data de consulta.
6. Testes realizados, resultados e limites de validação.
7. Uma lista curta de dados, contratos e decisões pendentes antes de produção.
8. Estrutura final do código, principais refatorações, compatibilidade dos dados e evidência de preservação das funcionalidades.

Não termines num plano quando houver trabalho autorizado que possas executar. Não declares «100% conforme ao RGPD» ou «tudo dentro da lei» com base apenas em páginas legais e testes. Distingue claramente o que foi implementado e validado do que depende do operador e de revisão jurídica.

## Fim do prompt

## Referências oficiais para orientar a execução

- [RGPD — Regulamento (UE) 2016/679](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX%3A32016R0679).
- [CNPD — Consentimento](https://www.cnpd.pt/organizacoes/areas-tematicas/consentimento/).
- [Comissão Europeia — Princípios do tratamento de dados](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/principles-gdpr_en).
- [Your Europe — Cookies e privacidade em linha](https://europa.eu/youreurope/business/growing/digitalising/online-privacy/index_pt.htm).
- [Lei n.º 46/2012 — alteração ao regime português de armazenamento/acesso no equipamento](https://diariodarepublica.pt/dr/detalhe/lei/46-2012-174793).
- [EDPB — Cookie Banner Taskforce](https://www.edpb.europa.eu/documents/task-force-report/report-of-the-work-undertaken-by-the-cookie-banner-taskforce_en).
- [DL n.º 7/2004 — identificação do prestador, artigo 10.º](https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2004-73199154-73197494).
- [DL n.º 74/2017 — Livro de Reclamações](https://diariodarepublica.pt/dr/detalhe/decreto-lei/74-2017-107541411).
- [DL n.º 102/2017 — alteração dos deveres de informação RAL](https://diariodarepublica.pt/dr/detalhe/decreto-lei/102-2017-108041482).
- [Lei n.º 63/2019 — arbitragem necessária em determinados conflitos de consumo](https://diariodarepublica.pt/dr/detalhe/lei/63-2019-123962147).
- [DL n.º 59/2021 consolidado — divulgação de linhas telefónicas](https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2021-167292612).
- [Comissão Europeia — encerramento da plataforma ODR](https://consumer-redress.ec.europa.eu/site-relocation_en).

Estas referências devem ser verificadas novamente na data de execução; a aplicabilidade depende do operador e do funcionamento final do site.
