# Inventário técnico

Base examinada: `67868274e0cd46162f714fa553a76296735895b6`. Os caminhos seguintes descrevem o código disponível. A execução observada consta da matriz.

## Páginas e código executável

```text
.github/workflows/ci.yml
api/index.js
db/migrations/0001_inicial.sql
db/migrations/0002_falhas_campanha.sql
db/migrations/0003_cursor_limpeza_cv.sql
db/migrations/0004_recuperar_palavra_passe.sql
db/migrations/0005_publicacoes.sql
db/migrations/0006_anexos_newsletter.sql
privado/css/panel-communications.css
privado/css/panel.css
privado/js/content-client.js
privado/js/panel-communications.js
privado/js/panel-pdf-preview.js
privado/js/panel.js
privado/painel/index.html
public/404.html
public/contactos/index.html
public/cookies/index.html
public/css/auth.css
public/css/communications.css
public/css/devplus.css
public/css/fonts.css
public/css/gallery.css
public/css/home.css
public/css/legal.css
public/css/mobile.css
public/css/motion.css
public/css/refinement.css
public/css/stores-mobile.css
public/css/styles.css
public/css/transitions.css
public/css/viewer-mobile.css
public/google94f09145a69fd3df.html
public/index.html
public/informacao-legal/index.html
public/js/app.js
public/js/auth.js
public/js/contact-dialog.js
public/js/content-store.js
public/js/devplus-mark.js
public/js/favorites.js
public/js/flyer-preview.js
public/js/flyer-store.js
public/js/forms.js
public/js/gallery.js
public/js/icons.js
public/js/legal.js
public/js/menu.js
public/js/motion.js
public/js/nearest.js
public/js/pdf-service.js
public/js/privacy-controls.js
public/js/publication-nav.js
public/js/store-contact.js
public/js/store-map.js
public/js/transitions.js
public/js/utils.js
public/js/viewer.js
public/login/index.html
public/newsletter/index.html
public/privacidade/index.html
public/trabalhe-connosco/index.html
scripts/check.mjs
scripts/conta-sql.mjs
scripts/conta.mjs
scripts/db-migrate.mjs
scripts/dev.mjs
scripts/smoke.mjs
scripts/test.mjs
scripts/vendor-blob-client.mjs
server/app.js
server/auth.js
server/blob.js
server/communications/attachments.js
server/communications/campaigns.js
server/communications/dashboard.js
server/communications/fields.js
server/communications/forms.js
server/communications/mail.js
server/communications/newsletter.js
server/communications/template.js
server/config.js
server/content/base.js
server/content/flyer.js
server/content/publish.js
server/content/repository.js
server/content/routes.js
server/content/validate.js
server/db.js
server/http.js
server/maintenance.js
server/painel.js
server/rate-limit.js
vercel.json
```

## Rotas dinâmicas

```text
GET /api/saude
POST /api/auth/login
POST /api/auth/logout
GET /api/auth/session
POST /api/auth/recovery
POST /api/auth/reset-password
POST /api/auth/change-password
GET painel e seis assets privados conforme vercel.json
GET /api/content
PUT /api/content
DELETE /api/content
GET /api/flyer
GET /api/flyer/pdf
POST /api/flyer/upload-token
PUT /api/flyer
DELETE /api/flyer
POST /api/content/import
GET /data/lojas.json
GET /data/folheto.json
GET /data/config.json
GET /data/legal.json
GET /data/folheto-publicado.pdf
GET /api/communications/config
POST /api/messages
POST /api/careers
POST /api/newsletter/subscribe
POST /api/newsletter/action
GET /api/communications
GET /api/communications/cv/:id
GET /api/communications/mail/:id
POST /api/communications/campaign
POST /api/communications/test
POST /api/communications/send
POST /api/communications/delete
POST /api/communications/status
POST /api/communications/retry
GET /api/cron/hourly
```

## Fronteiras e fluxos

- **Visitante anónimo.** A capa reúne lojas, horários, pesquisa, mapa, galeria, folhetos e promoções; contactos, candidaturas, gestão de newsletter, login e três páginas legais têm páginas próprias. O HTML estático inclui sitemap, robots, 404 e validação da Search Console. Menu, consentimento e transições são partilhados.
- **Visitante com ligação de e-mail.** Confirma/cancela a newsletter ou recupera a palavra-passe. O navegador entrega o token ao servidor por POST após ler o fragmento da ligação.
- **Conta autenticada.** O painel edita, importa, exporta e repõe lojas, gere espaços de publicação, pedidos, CV, campanhas e caixa de saída. As funções de administração passam pela mesma sessão, sem níveis de conta distintos nas rotas examinadas.
- **Vercel.** Raiz estática `public/`, função em `api/index.js` com Node 24, região `fra1`, rewrites explícitos para API, painel e dados. Cron à hora e 17 minutos. Painel e módulos vivem em `privado/`, incluindo os dois CSS privados. O GitHub Actions instala pelo lockfile e executa as três suites.
- **Dados públicos.** O Neon é a fonte de edição. A aplicação publica um snapshot no Blob privado e invalida cache por etiqueta de ambiente. Os GET públicos leem o snapshot e conteúdo local, sem query Neon no caminho de leitura. `conteudo/base/` origina as reservas estáticas da capa; o PDF publicado aponta para Blob público. Os mapas usam mosaicos OpenStreetMap, pesquisa ArcGIS e ligações para direções.
- **Dados privados.** Contas, sessões, limites, pedidos, subscrições, fila, campanhas e referências a anexos residem em PostgreSQL. CV e anexos da newsletter ficam no Blob privado. Folhetos pendentes e publicados usam Blob público. Migrações 0001–0006 incluem esquema inicial, falhas de campanha, cursor de limpeza, recuperação de palavra-passe, publicações e anexos.
- **Correio.** Contacto e candidatura registam pedidos e colocam notificações na fila. Newsletter usa confirmação dupla e expedição por campanha. A recuperação também usa fila. Nodemailer comunica com SMTP; o cron processa a fila e retenção.
- **Ativos e riscos principais.** Sessões, ligações de recuperação, CV, subscritores, pedidos, credenciais e capacidade de publicar/enviar são ativos sensíveis. Entradas públicas, browser, sessão, armazenamento, SMTP e agendamento são fronteiras de confiança. O painel concentra várias operações privilegiadas numa sessão.

## Revisão de dependências copiadas

A versão PDF.js 4.10.38 do manifesto está fora dos intervalos vulneráveis descritos nos dois avisos do mantenedor consultados. Foi uma comparação de versões. [Aviso de 2024](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq) · [Aviso de 2026](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j)

As páginas de avisos dos três outros repositórios consultados mostravam zero avisos publicados. [Leaflet](https://github.com/Leaflet/Leaflet/security/advisories) · [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster/security/advisories) · [PageFlip](https://github.com/Nodlik/StPageFlip/security/advisories)

## Integridade, publicação e histórico

- O manifesto de dependências copiadas lista 27 entradas, todas com SHA-256 correspondente nesta cópia. Inclui Leaflet 1.9.4, MarkerCluster 1.5.3, PDF.js 4.10.38, PageFlip 2.0.7 e fontes locais. O cliente do Blob tem versão e licença próprias. O `npm audit` abrange o lockfile, pelo que a pesquisa de avisos de código copiado é uma verificação distinta.
- Foram resolvidas 188 referências `href`/`src` locais de HTML estático, sem ficheiro em falta. A contagem exclui fragmentos, recursos externos e marcação gerada por JavaScript.
- A pesquisa heurística teve 964 blobs de texto até 1 MB nas refs Git locais. As duas correspondências revistas eram um marcador de chave em código vendorizado e uma ligação sintética de teste. A pesquisa exclui binários, ficheiros maiores e formatos de segredos fora dos padrões. O único `.env*` rastreado na árvore atual é `.env.example`. `.env` e `.runtime` estão ignorados.
- A configuração de publicação exclui a pasta de auditoria, arquivos, documentação, painel e migrações da raiz estática. As verificações em produção abrangeram as rotas privadas conhecidas constantes do smoke e a resposta 404 a uma página desconhecida. O artefacto efetivo completo do fornecedor e as consolas não foram inspecionados.
- O dossier de tarefa 13 e a verificação do PR #32 registam evidência histórica de Preview, DNS e SMTP. O código de base já contém as mudanças posteriores do #33 e #35. A evidência histórica é útil para localizar percursos e regressões a repetir.
