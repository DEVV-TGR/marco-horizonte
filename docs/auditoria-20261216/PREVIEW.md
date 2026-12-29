# Verificação da Preview do PR #37

URL: https://marco-horizonte-git-codex-auditoria-20261216-dev-plus1.vercel.app/

Verificação de 17/12/2026 sobre o commit `1e121bc4c99d2e23d1e65d7e905ce6c18a460e7f`, deploy [6VhP6Jf8pYUcPe6A3TovBMQdeymR](https://vercel.com/dev-plus1/marco-horizonte/6VhP6Jf8pYUcPe6A3TovBMQdeymR). Navegador integrado com acesso autorizado pela proteção da Vercel. O commit seguinte acrescenta apenas este registo de verificação, sem alterar o código publicado.

## Resultado na Preview

- Capa: nove lojas e newsletter fechada; módulo `app.js?v=20261216-r2`; sem overflow no documento a 320 px.
- Menu a 320 px: Enter abriu e passou o foco para a navegação; Escape fechou e devolveu o foco ao botão.
- Contactos, candidatura e página de ação da newsletter a 320 × 700, 390 × 844 e 1440 × 900: nove observações, todas sem overflow no documento, com títulos e módulo `forms.js?v=20261216-r1` corretos.
- Contactos e candidatura: aviso de indisponibilidade visível e botões desativados nas três larguras; os controlos de Contactos também foram conferidos como desativados. Inspeção visual de Contactos a 320 px após a transição de entrada, sem erro de consola observado nessa página.
- Newsletter sem token: botão desativado. Com token sintético e ações `confirm` e `unsubscribe`: rótulo correto, botão disponível e fragmento apagado do endereço. Não foram submetidas essas ações na Preview.
- `/api/communications/config`: `available: true`, `testMode: true`, `privacyVersion: "2026-12-14"`. O modo de correio local mantém os formulários fechados pelas regras normais.
- `/api/saude`: corpo `{"ok":true}`. Sem sessão da aplicação, `/api/auth/session` declarou `authenticated: false`; `/api/content` e `/js/panel-communications.js` devolveram a mensagem de início de sessão obrigatório. `/painel/` redirecionou para `/login/?next=%2Fpainel%2F`.

O smoke por terminal, sem cookies nem token de bypass, foi bloqueado pela proteção da Vercel: 17 respostas 302 da proteção, 0/17 verificações da aplicação. Isto não é um resultado aprovado nem demonstra falha da aplicação. A verificação acima foi feita no navegador autorizado; os códigos HTTP e os cabeçalhos privados continuam cobertos pelos testes locais, não foram medidos por esta observação DOM. Não se alterou a proteção nem se exportaram cookies para repetir o smoke.

Não houve escritas, login da aplicação, envio de correio ou alteração de flags na Preview. As verificações com formulários abertos e sessão autenticada foram feitas no E2E abaixo.

## E2E local de 17/12/2026

Node 24, PostgreSQL descartável, Blob em memória e SMTP de captura, `http://localhost:3117`. Sem credenciais operacionais nem envio de correio para fora do computador.

- Contactos: submissão sintética aceite; confirmação apresentada com foco; e-mail, mensagem e privacidade limpos só depois do sucesso; botão novamente disponível.
- SMTP de captura: uma mensagem recebida, contendo o texto sintético do ensaio.
- Painel: login com a conta descartável; pedido recebido e consultado; «Marcar como tratado» atualizado para «Marcar por ler», com foco no botão; logout regressou ao login com confirmação de sessão terminada.
- Preservação de campos/CV e ações perante sucesso inválido: quatro regressões automatizadas em `tests/forms-state.mjs`. Também foram testadas com mutações numa cópia descartável: limpar os campos ou esconder a ação antes da resposta faz os testes falhar.

## Limites

Este registo não substitui a auditoria integral de acessibilidade, equipamentos físicos, upload direto, SMTP externo ou restauro de fornecedores. As escritas acima ocorreram apenas no E2E descartável. Não foram alteradas variáveis, bases ou stores da Preview/produção.
