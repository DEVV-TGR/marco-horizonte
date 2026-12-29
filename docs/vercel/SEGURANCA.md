# Segurança do backend na Vercel

Este é o guia atual da função Node.js 24 (`api/index.js` e `server/`). O guia do servidor anterior foi conservado em [histórico](../historico/BACKEND-SEGURANCA-20261013.md); os seus comandos e ficheiros de configuração já não são usados.

## Exposição pública e armazenamento

A Vercel publica apenas `public/`. O painel vive em `privado/` e os seus HTML, JavaScript e CSS são servidos pela função depois de verificar a sessão. Sem sessão, as páginas privadas redirecionam para o login e os módulos/APIs devolvem 401. Não colocar ficheiros estáticos nos caminhos que os rewrites reservam ao painel e aos dados: os estáticos ganham aos rewrites.

Contas, sessões, pedidos, subscritores e fila ficam no Postgres do projeto Neon `marco-horizonte`. CV e snapshot de conteúdo ficam no Blob privado; o PDF publicado do folheto fica no Blob público. Os leitores públicos consultam o snapshot sem acordar o Neon. Nenhuma credencial ou ficheiro privado pertence a `public/`, aos exports do painel ou ao Git.

Ambientes: `main` do Neon e stores `*-producao` só em Production; ramo `preview` em Preview; ramo `dev` em Development; estes dois usam os stores `*-testes`. As chaves de hashing e newsletter são distintas por ambiente. Não usar dados de visitantes nos ambientes de teste. Configuração e esquema: [VARIAVEIS.md](VARIAVEIS.md), [DADOS.md](DADOS.md).

## Contas, palavras-passe e sessões

Não há registo público ou conta de demonstração de acesso automático. `node scripts/conta.mjs adicionar <email>` pede a palavra-passe sem eco e produz SQL para o operador aplicar no ramo correto. A criação e desativação de acessos e a distribuição por canal seguro estão descritas em [OPERACAO.md](OPERACAO.md).

Os registos usam PBKDF2-HMAC-SHA256 com 600 000 iterações, salt aleatório de 32 bytes e comparação em tempo constante. O formato mantém compatibilidade com os hashes antigos; um fixture independente em `tests/server/auth.test.mjs` prova essa compatibilidade sem executar o servidor removido. A criação de palavra-passe exige 12 a 512 caracteres; o login aceita até 512 pontos de código e faz o custo de derivação também para contas inexistentes ou inativas, com resposta genérica.

O cookie `mh_panel_session` tem `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`. O token aleatório só fica no navegador; o Postgres guarda o hash SHA-256 do token, a conta, a versão do hash da palavra-passe e a expiração. Sessões duram oito horas, sobrevivem a reinícios da função e são recusadas se expirarem, a conta desaparecer/ficar inativa ou a palavra-passe mudar. O login cria a nova sessão, revoga a anterior desse navegador e limpa o contador do IP numa transação; o logout apaga a sessão.

Todas as contas do painel podem consultar os pedidos e os CV. Não há funções/permissões distintas por área. Só atribuir acesso a pessoas autorizadas para o conjunto dessas operações.

## Origem, corpos e limitação de pedidos

Escritas JSON exigem `Content-Type: application/json`, objeto JSON e origem permitida se o cabeçalho `Origin` estiver presente. Pedidos com `Sec-Fetch-Site: cross-site` são recusados. Clientes JSON sem `Origin` continuam sujeitos à autenticação e às restantes validações. Multipart exige `Origin` presente e permitido. Não há CORS permissivo.

Production aceita a origem HTTPS configurada; Preview aceita os domínios próprios da Vercel e eventual origem explicitamente configurada; Development usa por omissão `http://localhost:3000`. Os limites de leitura do corpo são aplicados também a streams, sem confiar apenas em `Content-Length`.

Login: cinco tentativas por 60 s por IP. Formulários: dez pedidos por dez minutos por IP, com honeypot. A chave do cliente usa HMAC com `MH_HASH_KEY`; o IP em claro não fica nos contadores da aplicação. Os limites persistem no Postgres e são atualizados atomicamente. Não os tratar como proteção completa contra abuso ou substituto dos controlos do fornecedor de alojamento.

## PDF, CV e publicação

- CV: PDF até 4 MB, por multipart, sem URL público. A validação verifica extensão, tamanho mínimo/máximo, prefixo `%PDF-` e fim do ficheiro (`%%EOF` nos últimos 2048 bytes, o critério do folheto), antes de qualquer escrita no Blob ou na base. Recusa ficheiros cortados ou só com o cabeçalho, mas não garante que o PDF abra. Não inspeciona scripts, anexos, ações internas nem número de páginas, e não recusa um CV por os ter. O navegador faz a mesma verificação antes de enviar; quem decide é o servidor. O download exige sessão e usa `attachment`, `no-store` e nome fixo. O e-mail de candidatura leva só aviso/referência, não o currículo.
- Folheto: até 30 MB e 40 páginas. O navegador envia diretamente para um caminho pendente no Blob público, com token de curta duração limitado ao caminho, tamanho e tipo. A função valida antes de publicar; o token global do store nunca sai para o navegador.
- No **folheto**, a inspeção verifica assinatura/fim do PDF e recusa indicadores comuns de JavaScript, anexos e ações automáticas. Não é um parser PDF completo nem um scanner de malware; não garante deteção de conteúdo ativo oculto em estruturas comprimidas. Destes controlos, os CV só partilham a verificação da assinatura e do fim do ficheiro; quem os descarrega não deve presumir que o ficheiro foi analisado contra malware.
- A publicação escreve um snapshot único no Blob privado e invalida a cache pública. Se a publicação falhar, o snapshot anterior mantém-se inteiro. A limpeza preserva o PDF publicado e as margens da cache.
- Se a resposta ao COMMIT se perder, a aplicação não presume rollback nem repete a operação. Preserva o CV ou a cópia nova do folheto, devolve 503 com resultado por confirmar e descarta a ligação. O cron só remove ficheiros sem referências após uma hora; falhas ao consultar as referências conservam-nos. No folheto, o snapshot anterior mantém-se e a próxima publicação pode publicar o estado já gravado.

Validações e contratos completos: [ARQUITETURA.md](ARQUITETURA.md).

## Correio, retenção e informação legal

O modo `local` só cria mensagens de teste na caixa de saída. SMTP exige TLS e remetente/destinos configurados; não equivale a garantia de entrega. Só `failed` pode voltar à fila manualmente. `uncertain` exige confirmar o resultado com o fornecedor e não pode ser repetido pelo painel. A reclamação atómica de cada mensagem impede envio duplicado por workers concorrentes; a reconciliação das campanhas serializa cancelamentos e retries.

O cron é autenticado por `CRON_SECRET`, comparado em tempo constante. Só Production tem este segredo e só o deploy de produção agenda o cron. Fora de produção a rota responde 401 antes de tocar na base. A retenção corre antes do SMTP, com falhas isoladas por regra e totais sem dados pessoais; CV indisponíveis não bloqueiam todos os pedidos. Os prazos, limites de execução e cópias estão em [OPERACAO.md](OPERACAO.md).

Os formulários de produção ficam fechados até configurar SMTP, destinos, identidade e privacidade, `MH_LEGAL_READY=1` e `conteudo/base/legal.json` aprovado. O teste interno de campanha para `MH_TEST_EMAIL` tem a exceção descrita em [COMUNICACOES.md](../COMUNICACOES.md). As flags não substituem revisão humana, contratos ou procedimentos do operador.

## Configuração, logs e recuperação

A função valida a configuração no arranque. Uma variável obrigatória em falta ou inválida fecha o serviço com 503; o log mostra só o nome da variável. Não colocar valores reais em `.env.example`, PRs, comandos partilhados ou capturas. Credenciais de produção permanecem nas consolas Vercel/Neon; migrações nunca correm no build.

As respostas privadas e os erros JSON usam `Cache-Control: no-store`; a cache pública é deliberada apenas nos dados publicados. A Vercel define (`vercel.json`) `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (câmara, microfone, pagamentos e USB negados; localização só para o próprio site, que a usa para a loja mais próxima) e `Strict-Transport-Security: max-age=63072000; includeSubDomains` (sem `preload` por agora).

A CSP é completa desde a revisão final (14/12/2026): scripts, estilos, fontes e workers só do próprio site, sem `'unsafe-inline'` nem `'unsafe-eval'`; imagens também de `data:`, `blob:` e dos mosaicos do mapa (`https://tile.openstreetmap.org`); ligações ao próprio site, a `blob:` (folheto guardado no navegador), à pesquisa de moradas da Esri (`https://geocode.arcgis.com`) e ao Blob público (`https://*.public.blob.vercel-storage.com`, para onde `/data/folheto-publicado.pdf` redireciona; o PDF.js e o painel leem o folheto com `fetch`); `object-src`, `frame-src` e `frame-ancestors` a `'none'`; `base-uri` e `form-action` a `'self'`. O painel (`/painel`, `/painel/…`) tem a mesma CSP com mais `https://vercel.com` em `connect-src`, para o envio direto do folheto para o Blob. Não pode haver `<script>` inline, atributos `style="…"` nem `on…="…"` nas páginas e nos módulos (os estilos dinâmicos usam `element.style`, que a CSP aceita); o PDF.js abre-se com `isEvalSupported: false`. O teste `tests/server/cabecalhos.test.mjs` verifica tudo isto. Um serviço externo novo tem de entrar na CSP (e nesse teste) no mesmo PR.

`/.well-known/security.txt` dá o contacto da DevPlus para reportar falhas; o `Expires` tem de ser renovado todos os anos (o teste falha quando expira).

Os logs da aplicação classificam rota/código e falhas operacionais com texto fixo, sem e-mails, IPs, cookies, tokens, mensagens, nomes de CV ou erros brutos do fornecedor. Os logs e a observabilidade da própria Vercel têm configuração e retenção próprias, a rever pelo operador. Não confundir a ausência desses dados nos logs da aplicação com ausência de tratamento pelo alojamento.

Contas desativadas, chaves expostas, cópias Neon e recuperação estão em [OPERACAO.md](OPERACAO.md). Um backup do Neon não copia os ficheiros do Blob; cópias não são limpas pelo cron. A reversão de um deploy não recupera dados já apagados nem deve apagar bases/colunas. O operador precisa de responsáveis, controlo de acessos e procedimento de incidente.

## Verificação e limites

`npm test` cobre autenticação, origem, limites, ficheiros privados, publicação, retenção e SMTP simulado/local. `npm run test:postgres` verifica concorrência e upgrade num PostgreSQL descartável real. `npm run check` verifica sintaxe.

A Tarefa 13 ainda precisa de validar o produto completo na preview, incluindo SMTP real. A execução automática do cron só é confirmada na passagem a produção. Os testes não certificam a configuração das consolas, segurança do fornecedor, análise de malware ou aprovação legal.
