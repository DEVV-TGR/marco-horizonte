# Auditoria do Marco Horizonte · 16 de dezembro de 2026

**Parecer.** A versão auditada passou os percursos essenciais executados e os pedidos de leitura em produção. Foram reproduzidos e corrigidos localmente dois defeitos dos formulários públicos. A evidência é suficiente para submeter a correção focada a revisão. O risco de consistência entre PostgreSQL e Blob, que condicionava este parecer, foi corrigido no [PR #38](https://github.com/DEVV-TGR/marco-horizonte/pull/38), integrado em `main` a 29/12/2026 (`11907cc`). Mantêm-se as pendências indicadas abaixo. A auditoria não certifica WCAG, segurança ou entrega de correio.

**Atualização de 17/12/2026.** A revisão acrescentou testes do estado dos formulários, critérios automáticos aos coletores e [evidência reproduzível](testes.txt), incluindo o [restauro](restauro.mjs). A [validação da Preview](PREVIEW.md) tem registo próprio. O caso de COMMIT incerto foi reproduzido para CV; a correção e as regressões entraram pelo [PR #38](https://github.com/DEVV-TGR/marco-horizonte/pull/38), separado desta correção do cliente.

**Atualização de 29/12/2026.** O #38 foi integrado em `main` (`11907cc`) e este ramo foi atualizado com esse `main`. A revalidação do conjunto está em [TESTES.md](TESTES.md).

## O que foi verificado

- **Produção.** 17 de 17 verificações de leitura aprovadas. As oito páginas avaliadas devolveram HTTP 200, assim como sitemap e robots. Uma página inexistente devolveu 404. Os pedidos HTTPS tiveram validação TLS bem-sucedida. A cobertura inclui redirecionamento anónimo do painel, respostas 401 das APIs e módulos testados e ausência de cache nessas respostas.
- **Aplicação local.** O servidor E2E executou o router real com PostgreSQL local, Blob em memória e SMTP de captura. Foram verificados contacto, candidatura sintética, confirmação e cancelamento de newsletter, autenticação e logout. A matriz inclui 94 observações no Chrome e mais 54 no Firefox e no WebKit.
- **Dados e operação.** As seis migrações foram testadas em PostgreSQL local. Foi exportada e restaurada uma base descartável com um registo sintético. Reaplicar as migrações na cópia restaurada não alterou o esquema.
- **Manutenção e segurança.** Foram examinadas as fronteiras de confiança, configuração, autenticação, acesso ao painel, uploads, snapshots, fila, retenção e publicação. A análise heurística de histórico, o inventário de dependências e o smoke de produção têm os seus limites documentados.

## Correções incluídas

1. Uma resposta de sucesso sem confirmação válida preserva os campos e apresenta um erro, em vez de limpar o formulário ou esconder a ação.
2. A newsletter já não depende dos dados das lojas para abrir o formulário de inscrição. A configuração de comunicações continua a controlar a sua disponibilidade.

A alteração afeta o cliente JavaScript e as referências de cache. Os testes cobrem a regressão e o contrato do cliente HTTP partilhado com a área privada. O registo inclui insucessos de execução e as limitações. O ramo local foi criado a partir de `origin/main` disponível no clone, em vez do ramo de promoções que estava aberto e tinha seis commits do upstream em falta. O commit auditado foi `67868274e0cd46162f714fa553a76296735895b6`.

## Pendências para a decisão de publicação

- Repetir na Preview isolada a entrega real do SDK de upload direto, confirmação de publicação e troca de PDF, purga CDN e isolamento da configuração por ambiente.
- Confirmar a validade estrutural de CV e anexos e a respetiva experiência de recuperação em caso de documento inválido.
- Validar em Safari nativo e dispositivos reais, com tecnologias de apoio, zoom e estados abertos. O teste de compatibilidade em Firefox e WebKit cobriu as páginas públicas e o menu móvel.
- Confirmar com os responsáveis as pendências de privacidade, direitos de materiais, correio, mapas, retenção externa e recuperação de cópias reais.

## Dossier

- [Inventário e fronteiras](INVENTARIO.md)
- [Matriz de cobertura](COBERTURA.md)
- [Problemas e riscos](PROBLEMAS.md)
- [Comandos, resultados e repetição](TESTES.md)
- [Evidência HTTP](http-producao.txt)
- [Chrome antes](chrome-antes.json), [Chrome depois](chrome-depois.json) e [compatibilidade Firefox/WebKit](compatibilidade.json)
- [Desempenho da capa em laboratório](desempenho.json)
- [Capa a 390 px](capa-390.png) e [Contactos a 320 px](contactos-320.png)

Referências técnicas usadas para orientar a revisão defensiva de segurança e a cobertura de acessibilidade. [OWASP ASVS](https://owasp.org/projects/asvs/) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
