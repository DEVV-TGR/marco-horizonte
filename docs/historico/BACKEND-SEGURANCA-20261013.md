> **Registo histórico — backend Python removido na Tarefa 12.** Estes comandos e configurações deixaram de se aplicar. Guia atual: [Segurança na Vercel](../vercel/SEGURANCA.md).

# Acesso, publicação partilhada e recuperação — 13 de outubro de 2026

## Estado e limites

A demo continua a usar o mesmo cookie, rotas, chaves de localStorage e base IndexedDB. Sem configuração adicional, as alterações às lojas e os PDFs ficam apenas no navegador e origem. O servidor só escuta no endereço local neste modo. Nenhuma conta real, publicação remota, fornecedor ou alojamento foi configurado.

Há agora um modo opcional `MH_CONTENT_MODE=server`: o painel publica conteúdo através de APIs autenticadas num ficheiro SQLite privado. O site público lê as lojas e o folheto publicados. O armazenamento não se transforma automaticamente: a migração exige a ação explícita de importar no painel, com pré-visualização e confirmação. Os dados locais originais são conservados. A importação substitui o conjunto de alterações publicadas e o PDF numa única transação; `flyer:null` repõe o folheto original, tal como a ação de reposição integral.

A identificação do operador, os contactos para direitos, a infraestrutura de produção, a lista de trabalhadores autorizados e os prazos de conservação de conteúdo/cópias continuam por confirmar. Configurar o modo partilhado não resolve essas decisões nem certifica conformidade jurídica.

## Estrutura

- `server.py`: rotas HTTP, cookies, origem, limites de pedidos e respostas.
- `backend/auth.py`: configuração, derivação de passwords, contas e sessões em memória.
- `backend/files.py`: política comum de recursos públicos; ficheiros inesperados, ocultos, symlinks, scripts do servidor, backups e dados privados não são servidos.
- `backend/content.py`: validação e transações SQLite, importação, publicação e backup/restauro.
- `preview_mobile.py`: site público isolado sob `/site/`, incluindo páginas legais; sem login, painel ou API de escrita.
- `js/auth.js`: entrada e vigilância da sessão; cancela pedidos, listeners e timers ao terminar, e verifica novamente uma página restaurada pelo navegador.

A lista explícita de páginas, dados e módulos públicos deve ser atualizada quando forem acrescentados recursos. Fotografias/fontes são admitidas em `assets`; bibliotecas públicas versionadas ficam em `assets/vendor`. Não colocar segredos em recursos de frontend, incluindo ficheiros JSON permitidos.

## Sessões, passwords e pedidos

A sessão usa `mh_panel_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` e `Expires`, durante até oito horas. `Secure` é obrigatório no modo de produção HTTPS. Um novo login roda o token e revoga a sessão anterior desse navegador. Logout, expiração, reinício do processo, desativação da conta, alteração do hash ou invalidade do ficheiro de contas revogam o acesso. Sessões e os IPs usados para limitar tentativas são eliminados em memória pelo ciclo do servidor: sessão ao expirar, tentativas no fim da janela de 60 segundos. O painel verifica novamente a sessão ao regressar ao separador e, enquanto visível, a cada 45 segundos.

Os hashes usam PBKDF2-HMAC-SHA256, 600 000 iterações e salt aleatório de 32 bytes; comparação em tempo constante. É uma alternativa da biblioteca standard, sem dependências pesadas, para esta solução pequena. A password de configuração não fica na configuração mantida pela aplicação. Nenhuma password ou token de sessão é guardado em localStorage, SQLite, exports ou logs. A evolução para um serviço de identidade/Argon2id pode ser avaliada na implantação efetiva.

Referência técnica consultada em 13/10/2026: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

As escritas exigem sessão válida em cada operação, JSON e a mesma origem. Origem externa, `Sec-Fetch-Site: cross-site`, formulários simples e CORS/preflight não autorizado são recusados. Clientes de linha de comandos podem omitir `Origin`; o servidor continua a exigir JSON e autenticação. Cinco tentativas de login por endereço em 60 segundos; limite de corpo e timeout por ligação. O proxy de produção deve acrescentar limites de ligações/pedidos adequados, conservar o Host validado e terminar HTTPS. Não confiar em `X-Forwarded-*` recebido diretamente do visitante.

As lojas são validadas no servidor: IDs existentes, campos conhecidos, tamanho, coordenadas finitas, sete dias, horários sem sobreposição, serviços previstos, fotografias locais e identidade/deep links preservados. O PDF aceita até 30 MB e 40 páginas declaradas, verifica assinatura/fim do documento e recusa indicadores comuns de scripts/anexos/ações automáticas. Esta validação não é um scanner de malware nem um parser PDF completo; documentos comprimidos podem ocultar informação que exige análise adicional num lançamento exposto. O visualizador não deve executar ações ou scripts de PDFs. O nome publicado é fixo e nunca é um caminho enviado pelo cliente.

## Ativar conteúdo partilhado localmente

Escolha uma pasta privada persistente, fora do site. Por exemplo, substitua `/caminho/privado/marco-horizonte` por uma pasta real previamente preparada com acesso apenas ao utilizador do serviço:

```sh
MH_CONTENT_MODE=server MH_DATA_DIR=/caminho/privado/marco-horizonte python3 server.py --port 8011
MH_CONTENT_MODE=server MH_DATA_DIR=/caminho/privado/marco-horizonte python3 preview_mobile.py --port 8012
```

O mesmo diretório permite à vista móvel ler o conteúdo publicado. O serviço móvel mantém a proibição de login e escritas. O fallback `.runtime/content.sqlite3` existe para ensaios locais; está excluído da exposição HTTP. A pasta tem modo 0700 e o SQLite 0600 quando criados pela aplicação. Configure cópias e verifique permissões do diretório efetivo no alojamento.

No modo partilhado, `data/config.json` recebe `contentMode:"server"` na resposta, `data/lojas.json` é a lista mesclada e `data/folheto.json` descreve o PDF publicado. `data/folheto-publicado.pdf` serve exclusivamente esse PDF. Conteúdo publicado é público; contas e passwords não pertencem ao banco de conteúdo.

## Contas individuais antes da produção

O modo `MH_ENV=production` exige `MH_SECURE_COOKIE=1` e `MH_ACCOUNTS_FILE` fora da raiz pública. A conta de demonstração é recusada nesse ficheiro. Não há registo público. O ficheiro é uma lista JSON de contas efetivamente autorizadas, cada uma apenas com `email`, `passwordHash` e `active` booleano.

Para gerar um hash, use:

```sh
python3 server.py --hash-password
```

A password é pedida sem eco e sem a colocar nos argumentos ou no histórico do terminal. Mínimo 12 caracteres; prefira uma frase longa e única. Coloque o hash gerado no campo `passwordHash` da conta confirmada, e proteja o ficheiro com permissões 0600. Não copie a password em claro para JSON. O formato é `pbkdf2_sha256$iterações$salt_hex$hash_hex`.

```sh
MH_ENV=production MH_SECURE_COOKIE=1 MH_ACCOUNTS_FILE=/caminho/privado/contas.json MH_CONTENT_MODE=server MH_DATA_DIR=/caminho/privado/conteudo python3 server.py --host 127.0.0.1 --port 8011
```

Este comando pressupõe proxy HTTPS configurado e revisto; não publica o site por si. Crie uma conta por pessoa autorizada. Ao retirar acesso, altere `active` para `false` ou remova a conta. A próxima consulta invalida as sessões dessa conta. Alterar o hash também as revoga. Atualize o ficheiro de forma atómica para evitar leituras parciais; um ficheiro inválido bloqueia o acesso por segurança. Para rotação global imediata, reinicie o servidor.

O operador deve definir criação/revisão/desativação de acessos, recuperação de passwords fora de canais públicos e análise de incidentes. Não foram inventados trabalhadores nem distribuídas credenciais reais.

## Contratos HTTP

| Rota | Acesso e operação |
| --- | --- |
| `GET /api/auth/session` | Sessão, e-mail, expiração e `contentMode`; 401 sem sessão |
| `POST /api/auth/login`, `POST /api/auth/logout` | JSON e origem; cookie criado/rodado ou revogado |
| `GET /api/content` | Autenticado; `{mode,version:1,stores:[overrides],updatedAt}` |
| `PUT /api/content` | Autenticado; `{store:objeto}` altera uma loja; `{stores:[...]}` substitui o snapshot |
| `DELETE /api/content` | Autenticado; `{id:"…"}` repõe uma loja; `{all:true}` repõe as lojas |
| `GET /api/flyer` | Autenticado; `{flyer:metadados|null}` |
| `PUT /api/flyer` | Autenticado; `{flyer:metadados,pdfBase64:"…"}` |
| `DELETE /api/flyer` | Autenticado; `{}` repõe folheto original |
| `POST /api/content/import` | Autenticado; `{stores:[...],flyer:metadados|null,pdfBase64?:"…"}` substitui atomicamente |

Metadados recebidos do PDF: `titulo`, `inicio`, `fim`, `nomeFicheiro`, `paginas`. O servidor produz o caminho fixo, tamanho real e `updatedAt`. As APIs de escrita respondem 409 quando o modo partilhado está desligado. APIs e ficheiros privados continuam inacessíveis na pré-visualização móvel. As atualizações de lojas individuais não substituem alterações simultâneas noutras lojas; a última gravação da mesma loja prevalece. O operador deve coordenar edições simultâneas da mesma loja/folheto e confirmar o snapshot antes de uma importação integral.

## Backup, restauro e conservação

```sh
MH_CONTENT_MODE=server MH_DATA_DIR=/caminho/privado/conteudo python3 server.py --backup-content /caminho/privado/copias/conteudo-20261013.sqlite3
```

A API de backup do SQLite copia um snapshot consistente e verifica `PRAGMA integrity_check`. O destino deve ser novo, fora da raiz pública e diferente da base ativa. Conserva lojas e PDF na mesma cópia. Teste o restauro num diretório separado antes de confiar na cópia.

Com o servidor parado:

```sh
MH_CONTENT_MODE=server MH_DATA_DIR=/caminho/privado/conteudo python3 server.py --restore-content /caminho/privado/copias/conteudo-20261013.sqlite3
```

Antes de restaurar, o comando cria uma cópia de recuperação dos dados atuais fora da raiz pública, verifica integridade, formato e conteúdo da cópia recebida, e restaura-a. Não edite nem apague WAL/SHM manualmente com SQLite ativo. A cópia de recuperação deve entrar na política de conservação.

As lojas/PDF publicados são mantidos até edição/reposição autorizada. O operador deve definir frequência, retenção, cifragem/acesso e eliminação das cópias conforme risco e necessidade; não foi inventado um prazo legal universal. Apagar conteúdo ativo não elimina cópias antigas automaticamente. Não incluir contas privadas ou arquivos do projeto em recursos públicos.

## Logs

Logs HTTP estão desligados por defeito. `MH_LOG_REQUESTS=1` escreve apenas data UTC, método, rota de API classificada ou `static/unavailable`, e estado HTTP em stderr. Não escreve IP, query/pesquisa, e-mail, corpo, password, cookie ou token. O SQLite guarda só conteúdo e instante de atualização. Não existe analytics nem auditoria de funcionários oculta. O destino e retenção do stderr, logs do proxy, backups e eventuais registos de incidente dependem do alojamento e do operador; rever antes da produção.

## Verificação

`python3 -m unittest discover -s tests -p 'test_*.py'` inclui autenticação, CSRF/origem, rotação/logout/expiração, throttling, ficheiros privados, configuração de produção, desativação/troca de password, publicação, validação, importação atómica, persistência, backup/restauro e isolamento móvel. `node tests/auth.mjs` verifica cleanup, cancelamento de pedidos tardios, página restaurada, erro de rede e logout. Os testes não substituem validação do proxy/HTTPS, segurança do alojamento, scanner de PDFs, recuperação operacional nem revisão jurídica.
