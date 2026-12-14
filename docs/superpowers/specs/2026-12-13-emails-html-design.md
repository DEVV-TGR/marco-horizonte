# E-mails em HTML com o logo (modelo B+C)

Data: 13/12/2026 · Modelo escolhido pelo Tomás: **B+C** (faixa azul com o logo ao centro e a
linha laranja do B, mais a fotografia e o título grande do C). Maqueta:
`docs/superpowers/mockups/2026-12-13-emails-modelos.html` (primeira coluna).

## Porquê

Os e-mails saem hoje só em texto simples. Funcionam, mas não parecem do Marco Horizonte.
O objetivo é que tenham a cara do site, sem perder nada do que já funciona.

## Objetivos

- Todos os e-mails passam a `multipart/alternative`: a parte de **texto fica igual à de hoje**,
  mais uma parte HTML no modelo B+C.
- Tipos abrangidos: campanha (real e teste), pedido de confirmação da inscrição, boas-vindas,
  aviso de mensagem e aviso de candidatura para o `suporte@`.
- Funciona no Gmail, no Outlook e no Apple Mail: tabelas, CSS em linha, até 600 px, modo
  escuro aceitável, e lê-se tudo com as imagens bloqueadas (texto alternativo e botões em HTML).
- A pré-visualização da caixa de saída no painel (`readText`) continua a mostrar o texto.

## Fora do âmbito

- Escolher a fotografia de cada campanha no painel (a campanha usa sempre a mesma fotografia).
- Um e-mail novo de confirmação do cancelamento (hoje não existe).
- Mudar os textos dos e-mails ou o editor do painel (continua texto simples).
- `server/maintenance.js` e `vercel.json` (PR #17 em curso).

## A evitar

- Aceitar HTML escrito no painel: o texto da campanha é **sempre escapado**; linhas em branco
  passam a parágrafos e mudanças de linha a `<br>`.
- Perder a identificação da empresa ou a ligação para cancelar.
- Engordar a base de dados: o MIME de cada destinatário fica guardado em `mail.mime` até sair.

## Abordagens consideradas

1. **Conteúdo estruturado ao lado do texto (escolhida).** Cada sítio que põe um e-mail em fila
   continua a passar o `body` de texto, exatamente como hoje, e passa também um objeto `html`
   com as peças do modelo (título, parágrafos, botão, detalhes, mensagem, rodapé). Um módulo
   novo desenha o HTML a partir dessas peças. O texto e os testes atuais ficam iguais.
2. **Converter o texto em HTML automaticamente** (parágrafos e ligações detetadas). Menos
   código, mas sem título, sem botões e sem tabela de detalhes: não dá o modelo escolhido.
3. **Uma só fonte que gera o texto e o HTML.** Mais arrumado a prazo, mas muda a parte de texto
   (que hoje segue os textos do Python e tem testes próprios). Fica para mais tarde, se fizer falta.

## Imagens: por URL, não por CID (decisão minha)

- As imagens vão por **URL absoluto** a partir de `config.siteUrl` (`MH_SITE_URL` em produção).
- Porquê não CID: embutir o logo e a fotografia acrescentaria cerca de 270 KB a **cada** e-mail,
  e o MIME fica guardado por destinatário na tabela `mail` até ser enviado. Uma campanha para
  1000 pessoas ocuparia cerca de 270 MB no Neon. Além disso, o Gmail mostra às vezes as imagens
  CID também como anexos.
- Custo aceite: o Outlook bloqueia imagens por defeito (aparece o texto «Marco Horizonte» e os
  botões funcionam). Nas previews da Vercel, protegidas por SSO, o Gmail não consegue carregar as
  imagens; só em produção aparecem.
- Ficheiros próprios e estáveis em `public/assets/email/` (logo e duas fotografias, cópias das
  atuais). Os e-mails ficam anos nas caixas de correio: se o site mudar de imagens, as dos e-mails
  antigos continuam a existir. Fica um comentário a pedir que não se mudem os nomes.

## Desenho

- **`server/communications/template.js` (novo):** `renderHtml(config, content)` devolve o
  documento HTML completo. Escapa tudo o que vem de fora. Peças possíveis em `content`:
  `preheader`, `eyebrow`, `title`, `body` (texto simples → parágrafos), `details` (pares
  nome/valor, com ligação opcional), `message` (texto do visitante, numa caixa), `button`
  (`label`, `url`), `after`, `fallback` (ligação em texto para quem não consegue carregar no botão),
  `hint`, `footer` (`note` + ligação), `hero` (`campaign`, `banner` ou nenhum) e `compact` (avisos internos).
  O rodapé leva sempre `identity(config)`. As ligações só aceitam `https:`, `http:` e `mailto:`.
- **`compose()` em `mail.js`:** recebe um `html` opcional. Com ele, o MailComposer recebe `text`
  (igual a hoje) e `html: renderHtml(...)` → `multipart/alternative`. Sem ele, fica só texto, como hoje.
- **`enqueue()`:** passa o `html` para `compose()`. Nada mais muda na fila nem no envio.
- **Quem chama:**
  - `campaigns.js`: título = assunto, fotografia da campanha, botão «Ver o folheto» quando a
    campanha tem folheto, rodapé com «Cancelar subscrição» (ou «Mensagem de teste.» no teste).
  - `newsletter.js`: confirmação (botão «Confirmar inscrição» + ligação em texto) e boas-vindas
    (rodapé com «Cancelar subscrição»), com a fotografia em faixa baixa.
  - `forms.js`: avisos compactos, sem fotografia, com a tabela de detalhes, a mensagem numa caixa
    e a nota de que responder ao e-mail responde ao visitante (o Reply-To já existe).
- **`readText()`:** passa a encontrar a parte `text/plain` dentro do multipart (e continua a ler
  as mensagens antigas de uma só parte).
- **Testes** (estilo dos atuais, com o `parseMail` dos testes a ler também o multipart): o MIME tem
  as duas partes; o HTML escapa `<script>` e `&`; as ligações para confirmar, cancelar e o folheto
  estão no HTML; a identificação da empresa está no HTML; `readText` continua a funcionar; uma
  ligação `javascript:` nunca entra num `href`. `npm test` e `npm run check` sem falhas.

## Fica para quem implementa

- Os tamanhos exatos e as cores seguem a maqueta; pequenos acertos para o Outlook são livres.
- O `preheader` da campanha é o início do texto (até cerca de 100 caracteres).
