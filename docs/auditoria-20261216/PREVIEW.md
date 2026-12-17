# Verificação da Preview do PR #37

URL: https://marco-horizonte-git-codex-auditoria-20261216-dev-plus1.vercel.app/

A pré-verificação de 17/12/2026 confirmou acesso à capa, nove lojas e newsletter fechada em modo local. A verificação completa sobre o deploy atualizado fica registada abaixo após o push dos ajustes. O servidor E2E local foi verificado separadamente; não se alteraram as flags da Preview para abrir formulários.

## E2E local de 17/12/2026

Node 24, PostgreSQL descartável, Blob em memória e SMTP de captura, `http://localhost:3117`. Sem credenciais operacionais nem envio de correio para fora do computador.

- Contactos: submissão sintética aceite; confirmação apresentada com foco; e-mail, mensagem e privacidade limpos só depois do sucesso; botão novamente disponível.
- Painel: login com a conta descartável; pedido recebido e consultado; «Marcar como tratado» atualizado para «Marcar por ler», com foco no botão; logout regressou ao login com confirmação de sessão terminada.
- Preservação de campos/CV e ações perante sucesso inválido: quatro regressões automatizadas em `tests/forms-state.mjs`. Também foram testadas com mutações numa cópia descartável: limpar os campos ou esconder a ação antes da resposta faz os testes falhar.

## Limites

Este registo não substitui a auditoria integral de acessibilidade, equipamentos físicos, upload direto, SMTP externo ou restauro de fornecedores. As escritas acima ocorreram apenas no E2E descartável. Não foram alteradas variáveis, bases ou stores da Preview/produção.
