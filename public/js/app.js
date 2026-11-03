import {
  distanceKm,
  locationMarkup,
  initLocation,
} from "./nearest.js?v=20261103-r1";
import { readFlyer } from "./flyer-store.js?v=20261014-r2";
import { applyStoreOverrides, getContentDiagnostics } from "./content-store.js?v=20261014-r2";
import {
  galleryMarkup,
  initGallery,
  cleanupGallery,
} from "./gallery.js?v=20261014-r2";
import { initFlyerPreview } from "./flyer-preview.js?v=20261014-r2";
import {
  esc as e,
  known,
  safeUrl,
  openingStatus,
  leafletActive,
  coordinates,
} from "./utils.js?v=20261014-r2";
import { initMotion } from "./motion.js?v=20261014-r2";
import { devplusMark } from "./devplus-mark.js?v=20261014-r2";
const root = document.querySelector("#app");
import { icon } from "./icons.js?v=20261102-r5";
export { icon };
import {
  storeAddress,
  storeDirections,
  photoMarkup,
  callMarkup,
  storeSchedule,
} from "./store-contact.js?v=20261014-r2";
import {
  openStoreContact,
  closeStoreContact,
} from "./contact-dialog.js?v=20261014-r2";
import { createFavorites } from "./favorites.js?v=20261014-r2";
import { createStoreMap } from "./store-map.js?v=20261014-r3";
let cfg,
  stores,
  flyer,
  t,
  selectedOrigin = null,
  storeMap;
let favorites;
try {
  favorites = createFavorites(localStorage);
} catch {
  favorites = createFavorites({
    getItem() {
      throw Error("storage unavailable");
    },
  });
}
let pageEvents = new AbortController(),
  locationCleanup,
  flyerCleanup,
  statusTimer;
function releaseMap() {
  storeMap?.release();
}

let motion;
const br = (s) => e(s).replace(/\n/g, "<br>");
const storeUrl = (s) => `?loja=${encodeURIComponent(s.slug)}`;
const brand = () =>
  `<a class="brand" href="./" aria-label="${e(cfg.marca.nome)}"><img src="${e(safeUrl(cfg.marca.logo))}" alt="${e(cfg.marca.nome)}" width="512" height="186"></a>`;
const button = (label, href, cls = "", ic = "arrow") =>
  `<a class="btn ${cls}" href="${e(safeUrl(href))}"${/^https:\/\//.test(href) ? ' target="_blank" rel="noopener noreferrer"' : ""}>${e(label)}${ic ? icon(ic) : ""}</a>`;
const directions = storeDirections;
const address = storeAddress;
const favoriteButton = (s) =>
  `<button type="button" class="icon-btn favorite ${favorites.has(s.id) ? "is-saved" : ""}" data-favorite="${e(s.id)}" aria-pressed="${favorites.has(s.id)}" aria-label="${favorites.has(s.id) ? "Remover" : "Guardar"} ${e(s.nome)} nas favoritas">${icon("heart")}</button>`;
function statusMarkup(s) {
  const status = openingStatus(s);
  return `<span class="store-status ${status}" data-status="${e(s.id)}">${e(t.lojas[status])}</span>`;
}
function explorerCard(s, i) {
  const nearest = !!selectedOrigin && i === 0 && coordinates(s);
  return `<article class="store-card explorer-store${nearest ? " is-nearest" : ""}" data-store="${e(s.id)}"><div class="store-card-top"><span class="store-number">${String(stores.indexOf(s) + 1).padStart(2, "0")}</span>${statusMarkup(s)}${favoriteButton(s)}</div><div class="explorer-store-heading"><h3><button type="button" class="store-select" data-map-store="${e(s.id)}" aria-label="Ver ${e(s.nome)} no mapa" aria-pressed="false">${e(s.nome)}</button></h3>${nearest ? `<span class="nearest-label">${e(t.proximidade.maisProxima)}</span>` : ""}</div>${selectedOrigin && coordinates(s) ? `<p class="distance-badge">${distanceKm(selectedOrigin, s.coordenadas).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} <span>${e(t.proximidade.distancia)}</span></p>` : ""}<div class="card-bottom"><a class="text-link" href="${storeUrl(s)}" aria-label="Conhecer a loja ${e(s.nome)}">${e(t.lojas.ver)}${icon("arrow")}</a><a class="card-directions" href="${e(directions(s))}" target="_blank" rel="noopener noreferrer" aria-label="Direções para ${e(s.nome)}">${icon("arrow")}</a></div></article>`;
}
function navigationHref(href) {
  return ["?pagina=lojas", "?pagina=encontrar"].includes(href)
    ? "./#lojas"
    : href.startsWith("#")
      ? `./${href}`
      : href;
}
function orderedNavigation() {
  const order = ["./#sobre", "./#folheto", "./#lojas", "./#contactos", "/trabalhe-connosco/"];
  const navigation = [...t.nav];
  if (!navigation.some(item => item.href === "/trabalhe-connosco/")) navigation.push({ label: "Trabalhe connosco", href: "/trabalhe-connosco/" });
  return navigation.sort((a, b) => {
    const rank = (n) => {
      const i = order.indexOf(navigationHref(n.href));
      return i < 0 ? order.length : i;
    };
    return rank(a) - rank(b);
  });
}
function explorerRedirect(query) {
  if (!["lojas", "encontrar"].includes(query.get("pagina"))) return null;
  const next = new URLSearchParams();
  if (query.has("morada"))
    next.set("morada", query.get("morada").slice(0, 160));
  return `./${next.size ? `?${next}` : ""}#lojas`;
}
function shell(content) {
  pageEvents.abort();
  pageEvents = new AbortController();
  motion?.destroy();
  locationCleanup?.();
  flyerCleanup?.();
  cleanupGallery();
  closeStoreContact();
  releaseMap();
  root.innerHTML = `<a class="skip" href="#conteudo">${e(t.ui.skip)}</a><header class="header"><div class="wrap header-inner">${brand()}<nav class="nav" id="navigation" aria-label="Navegação principal">${orderedNavigation()
    .map((n) => `<a href="${e(navigationHref(n.href))}">${e(n.label)}</a>`)
    .join(
      "",
    )}</nav>${button("Encontre a sua loja", "./#lojas", "header-cta", "pin")}<button class="icon-btn menu" aria-label="${e(t.ui.menu)}" aria-controls="navigation" aria-expanded="false"><span class="menu-lines" aria-hidden="true"><i></i><i></i><i></i></span></button></div><div class="reading-progress" aria-hidden="true"></div></header><main id="conteudo">${content}</main><footer class="footer"><div class="wrap footer-heading"><div>${brand()}<p>O seu supermercado de todos os dias.</p></div><p class="footer-slogan">Perto de si.<br><em>Bom para todos.</em></p></div><div class="wrap footer-stores"><span class="eyebrow">${e(t.rodapeLojas)}</span><nav aria-label="${e(t.lojas.todas)}">${stores.map((s) => `<a href="${storeUrl(s)}">${e(s.nome)}</a>`).join("")}</nav></div><nav class="wrap footer-legal" aria-label="Informação legal"><a href="privacidade/">Privacidade</a><a href="cookies/"><span>Cookies<span class="footer-cookie-detail"> e tecnologias semelhantes</span></span></a><a href="informacao-legal/">Informação legal</a><a href="/contactos/">Fale connosco</a><a href="/trabalhe-connosco/">Trabalhe connosco</a><a href="/#newsletter">Newsletter</a><button type="button" data-privacy-settings>Preferências de privacidade</button><a class="complaints-link" href="https://www.livroreclamacoes.pt/Inicio/" target="_blank" rel="noopener noreferrer">Livro de Reclamações Eletrónico ↗</a></nav><div class="wrap footer-bottom"><p>© ${new Date().getFullYear()} Marco Horizonte. <span>Horários sujeitos a confirmação.</span></p><a class="panel-entry" href="painel/">Área de gestão ${icon("arrow")}</a><a class="devplus-credit" href="${e(cfg.assinatura.url)}" target="_blank" rel="noopener">${devplusMark()}<span>${e(cfg.assinatura.prefixo)} <strong>${e(cfg.assinatura.nome)}</strong></span></a></div></footer><button type="button" class="back-top icon-btn" aria-label="Voltar ao topo">${icon("arrow")}</button>`;
  root.removeAttribute("aria-busy");
  const menu = document.querySelector(".menu"),
    nav = document.querySelector(".nav");
  menu.onclick = () => {
    const open = menu.getAttribute("aria-expanded") === "true";
    menu.setAttribute("aria-expanded", String(!open));
    menu.setAttribute("aria-label", open ? t.ui.menu : "Fechar menu");
    nav.classList.toggle("open", !open);
  };
  nav.addEventListener("click", () => {
    nav.classList.remove("open");
    menu.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-label", t.ui.menu);
  });
  document.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape") {
        if (nav.classList.contains("open")) {
          nav.classList.remove("open");
          menu.setAttribute("aria-expanded", "false");
          menu.setAttribute("aria-label", t.ui.menu);
          menu.focus();
        }
        if (document.querySelector(".map-panel.map-expanded")) {
          document.querySelector(".map-panel").classList.remove("map-expanded");
          const expand = document.querySelector("#map-expand");
          expand?.setAttribute("aria-pressed", "false");
          expand?.setAttribute("aria-label", "Expandir mapa");
          storeMap?.invalidate();
          expand?.focus();
        }
      }
    },
    { signal: pageEvents.signal },
  );
  root.addEventListener(
    "click",
    (ev) => {
      if (ev.target.closest("[data-contact-store]"))
        openStoreContact(stores, icon, storeMap.selectedId);
      if (ev.target.closest("[data-clear-favorites]")) {
        const result = favorites.clear();
        updateFavorites();
        showFavoriteStatus(result.message);
      }
      const flyerBtn = ev.target.closest("[data-flyer]");
      if (flyerBtn) openFlyer(flyerBtn.dataset.flyer === "demo");
      const fav = ev.target.closest("[data-favorite]");
      if (fav) {
        const id = fav.dataset.favorite;
        const result = favorites.toggle(id);
        updateFavorites();
        showFavoriteStatus(result.message);
      }
      const locate = ev.target.closest("[data-map-store]");
      if (locate) {
        focusStore(locate.dataset.mapStore);
      }
      if (ev.target.closest("[data-clear-map-store]")) {
        const id = storeMap.selectedId;
        resetStoreHighlight();
        storeMap.closePopup();
        document
          .querySelector(`.store-select[data-map-store="${id}"]`)
          ?.focus({ preventScroll: true });
      }
    },
    { signal: pageEvents.signal },
  );
  root.addEventListener(
    "error",
    (ev) => {
      if (ev.target.matches?.("[data-store-photo]")) ev.target.remove();
    },
    { capture: true, signal: pageEvents.signal },
  );
  motion = initMotion(root);
}
function updateFavorites() {
  document.querySelectorAll("[data-favorite]").forEach((b) => {
    const id = b.dataset.favorite;
    b.classList.toggle("is-saved", favorites.has(id));
    b.setAttribute("aria-pressed", String(favorites.has(id)));
    b.setAttribute(
      "aria-label",
      `${favorites.has(id) ? "Remover" : "Guardar"} ${stores.find((s) => s.id === id)?.nome} nas favoritas`,
    );
  });
}
function showFavoriteStatus(message) {
  const status = document.querySelector("#favorites-status");
  if (status) status.textContent = message;
}
function flyerCTA() {
  return leafletActive(flyer)
    ? `<button class="btn orange" data-flyer="real">${e(t.folheto.botao)}${icon("arrow")}</button><p class="small">${e(t.ui.validade)} ${formatDate(flyer.inicio)} ${e(t.ui.ate)} ${formatDate(flyer.fim)}</p>`
    : `${flyer.demo ? `<button class="btn orange" data-flyer="demo">Abrir folheto digital${icon("arrow")}</button>` : ""}`;
}
function formatDate(d) {
  return d
    ? new Intl.DateTimeFormat("pt-PT", {
        day: "numeric",
        month: "long",
      }).format(new Date(`${d}T12:00:00`))
    : "";
}
function chapterLabel(number, label) {
  return `<div class="chapter-label"><span class="chapter-number">${number}</span><span>${e(label)}</span><i aria-hidden="true"></i></div>`;
}
function infoTicker() {
  const labels = (t.faixa || []).map((label) =>
    String(label)
      .replace(/^\d+\s+lojas\b/, `${stores.length} lojas`)
      .replace(
        /^A fonte dos preços baixos$/,
        "Mais frescura. Mais poupança. Mais perto.",
      ),
  );
  const group = Array.from({ length: 4 }, (_, copy) =>
    labels
      .map(
        (label) =>
          `<span${copy ? ' aria-hidden="true"' : ""}>${e(label)}</span><i aria-hidden="true">✳</i>`,
      )
      .join(""),
  ).join("");
  return `<div class="home-ticker" tabindex="0" aria-label="Informações Marco Horizonte"><div class="ticker-window"><div class="ticker-track"><div class="ticker-group">${group}</div><div class="ticker-group" aria-hidden="true">${group}</div></div></div></div>`;
}
function publicDemoFlyer() {
  return flyer.demo
    ? { ...flyer.demo, titulo: "Folheto Marco Horizonte" }
    : undefined;
}
function home() {
  const flyerMode = leafletActive(flyer) ? "real" : "demo";
  const values = t.beneficios.map((item) => [
    item.icone,
    item.titulo,
    item.descricao,
  ]);
  shell(`<div class="home-editorial">
  <div class="home-opening">
  <section class="hero-section hero-panorama">
   <div class="hero-backdrop"><img src="assets/panorama-frescos-v4.jpg" srcset="assets/panorama-frescos-v4-1024.jpg 1024w, assets/panorama-frescos-v4-1600.jpg 1600w, assets/panorama-frescos-v4.jpg 1942w" sizes="100vw" alt="Composição panorâmica ilustrativa de fruta, legumes e broa, com luz natural" fetchpriority="high" decoding="async" width="1942" height="809"></div>
   <div class="wrap hero"><div class="hero-copy">
    <span class="eyebrow pill"><i></i>${e(t.hero.eyebrow)}</span>
    <h1>A fonte dos<br><em>preços baixos.</em></h1>
    <p>${e(t.hero.descricao)}</p>
    <div class="hero-actions"><button class="btn orange" data-flyer="${flyerMode}">Ver folheto${icon("book")}</button>${button("Descobrir as lojas", "#lojas", "outline", "arrow")}</div>
   </div></div>
   <div class="hero-photo-note"><span>${icon("sun")} O melhor do seu dia começa aqui.</span></div>
  </section>
  ${infoTicker()}
  </div>
  <section id="sobre" class="section about about-wide about-simple">
   <div class="wrap">
    ${chapterLabel("01", "O NOSSO HORIZONTE")}
    <div class="chapter-heading about-heading"><h2>As compras do dia a dia.<br><em>Com a nossa equipa.</em></h2><p>${e(t.sobre.descricao)}</p></div>
    <div class="about-gallery">${galleryMarkup(cfg.galeriaHorizonte, e, { layout: "showcase" })}</div>
    <div class="about-values values-row">${values.map(([ic, title, desc]) => `<article class="value-card"><span class="value-icon" aria-hidden="true">${icon(ic)}</span><div><h3>${title}</h3><p>${desc}</p></div></article>`).join("")}</div>
   </div>
  </section>
  <section id="folheto" class="flyer-section">
   <div class="wrap"><div class="leaflet-promo">
    <div class="flyer-copy">${chapterLabel("02", "O SEU FOLHETO")}
     <h2>Boas escolhas.<br><em>Página a página.</em></h2><p>${e(t.folheto.descricao)}</p>
     ${flyerCTA()}
     <div class="flyer-features"><span>${icon("book")}No telemóvel ou no computador</span><span>${icon("check")}PDF disponível para guardar</span></div>
    </div>
    <div class="flyer-display"><span class="flyer-edition">MARCO HORIZONTE <span>FOLHETO DIGITAL</span></span><button class="flyer-cover-scene" data-flyer="${flyerMode}" aria-label="Abrir o folheto"><div class="flyer-cover-frame" id="home-flyer-cover"><span class="flyer-preview-fallback">A preparar a primeira página…</span></div><span class="flyer-cover-hint"><span>Abra. Consulte. Escolha.</span><span class="flyer-open-icon">${icon("arrow")}</span></span></button></div>
    <div class="flyer-bottomline"><span>Da primeira página à sua próxima visita.</span><span>${icon("book")} Sempre à mão.</span></div>
    <span class="flyer-orbit" aria-hidden="true"></span>
   </div></div>
  </section>
  <section class="section home-stores" id="lojas">
   <div class="wrap">${chapterLabel("03", "AS NOSSAS LOJAS")}
    <div class="chapter-heading stores-heading"><h2>Nove lojas.<br><em>Encontre a sua.</em></h2><p>Escolha a loja, consulte os horários e prepare a sua visita.</p></div>
    <div class="store-search">${locationMarkup(t.proximidade, cfg.geocodificacao)}</div>
    <div class="store-explorer unified-explorer">
     <div class="explorer-toolbar"><p id="explorer-summary" role="status" aria-live="polite" aria-atomic="true">${stores.length} lojas para conhecer</p><button type="button" id="explorer-reset" class="btn outline" hidden>Limpar morada${icon("close")}</button></div>
     <div class="explorer-layout"><div class="explorer-results" id="explorer-results" role="region" aria-label="As nossas lojas"><div id="store-results">${stores.map(explorerCard).join("")}</div></div><div class="map-panel explorer-map" id="explorer-map">${mapToolbar()}<div id="map" class="map" role="region" aria-label="Mapa das nove lojas"></div><section class="map-selection" id="map-selection" aria-label="Loja selecionada" aria-live="polite" hidden></section><div class="map-card-footer" id="explorer-map-note">${icon("target")}Escolha uma loja para ver a morada e o percurso.</div></div></div>
    </div>
    <div class="favorites-info"><p>As favoritas são guardadas neste navegador por sua escolha.</p><button type="button" class="text-link" data-clear-favorites>Limpar favoritas</button><p id="favorites-status" role="status" aria-live="polite"></p></div>
   </div>
  </section>
  <section class="community-section" id="contactos" aria-labelledby="community-title">
   <div class="wrap">
    ${chapterLabel("04", "FALE CONNOSCO. FAÇA PARTE.")}
    <div class="chapter-heading community-heading"><h2 id="community-title">O nosso horizonte.<br><em>Também é o seu.</em></h2><p>A sua opinião ajuda-nos a melhorar. A sua vontade de fazer parte pode ser o início de uma nova oportunidade.</p></div>
    <div class="community-grid">
     <article class="community-card community-feedback" aria-labelledby="feedback-title">
      <div class="community-card-top"><span class="community-icon" aria-hidden="true">${icon("message")}</span><span class="community-kicker">ESTAMOS A OUVIR</span></div>
      <h3 id="feedback-title">A sua opinião<br>faz a diferença.</h3>
      <p>Comentários, sugestões ou reclamações: conte-nos como correu a sua visita e o que podemos fazer melhor.</p>
      <div class="community-card-bottom"><a class="btn" href="/contactos/">Comentários, sugestões e reclamações${icon("arrow")}</a><span>Escolha a loja e fale diretamente com a equipa.</span></div>
     </article>
     <article class="community-card community-careers" aria-labelledby="careers-title">
      <div class="community-card-top"><span class="community-icon" aria-hidden="true">${icon("team")}</span><span class="community-kicker">TRABALHE CONNOSCO</span></div>
      <h3 id="careers-title">Há lugar para si<br>na nossa equipa.</h3>
      <p>Gostamos de pessoas que gostam de pessoas. Envie o seu currículo e diga-nos em que lojas gostaria de trabalhar.</p>
      <div class="community-card-bottom"><a class="btn" href="/trabalhe-connosco/">Trabalhe connosco${icon("arrow")}</a><span>Nove lojas. Várias formas de fazer parte.</span></div>
      <span class="community-spark" aria-hidden="true">✳</span>
     </article>
    </div>
   </div>
  </section>
  <section class="contact-section contact-wide" id="contactos-lojas"><div class="contact contact-editorial">
   <figure class="contact-visual"><img src="assets/padaria-campanha-v3.jpg" srcset="assets/padaria-campanha-v3-640.jpg 640w, assets/padaria-campanha-v3-1024.jpg 1024w, assets/padaria-campanha-v3.jpg 1536w" sizes="100vw" alt="Composição panorâmica ilustrativa de broa e pão sobre uma mesa, com luz natural" loading="lazy" decoding="async" width="1536" height="1024"></figure>
   <div class="wrap contact-content"><div class="contact-copy"><span class="eyebrow">A CONVERSA CONTINUA</span><h2>Fale com a equipa<br><em>da sua loja.</em></h2><p>${e(t.contactos.descricao)}</p><div class="contact-actions"><button type="button" class="btn white" data-contact-store>Contactar a sua loja${icon("phone")}</button>${button(t.contactos.instagram, safeUrl(cfg.redes.instagram), "outline", "instagram")}</div></div></div>
  </div></section>
  <section class="newsletter-section" id="newsletter"><div class="wrap newsletter-layout"><div class="newsletter-copy"><span class="eyebrow">BOAS NOTÍCIAS, DIRETAS A SI</span><h2>O nosso horizonte.<br><em>Na sua caixa de entrada.</em></h2><p>Receba as novidades e o folheto. Mais perto das boas escolhas, sem perder uma oportunidade.</p></div><form class="newsletter-form" data-public-form="newsletter"><label class="newsletter-email-label">O seu e-mail<input type="email" name="email" autocomplete="email" placeholder="nome@exemplo.pt" maxlength="254" required></label><div class="form-trap" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div><label class="form-check"><input type="checkbox" name="consent" required><span>Quero receber por e-mail as novidades e o folheto Marco Horizonte. Posso cancelar a qualquer momento. <a href="/privacidade/#comunicacoes">Privacidade</a>.</span></label><p class="form-mode-note" data-form-mode role="status">A verificar disponibilidade…</p><p class="form-feedback" data-form-feedback role="status" tabindex="-1"></p><button class="btn" type="submit" disabled>Quero receber as novidades ↗</button></form></div></section>
 </div>`);
  import("./forms.js");
  initGallery(cfg.galeriaHorizonte);
  flyerCleanup = initFlyerPreview(
    leafletActive(flyer) ? flyer : publicDemoFlyer(),
    document.querySelector("#home-flyer-cover"),
  );
  initStoreExplorer();
}
function makeMap(...args) {
  return storeMap.makeMap(...args);
}
function mapToolbar() {
  return storeMap.mapToolbar();
}
function bindExplorerHighlight(...args) {
  return storeMap.bindExplorerHighlight(...args);
}
function focusStore(...args) {
  return storeMap.focusStore(...args);
}
function resetStoreHighlight() {
  return storeMap.resetStoreHighlight();
}
function orderedStores(point) {
  return point
    ? [...stores].sort(
        (a, b) =>
          distanceKm(point, a.coordenadas) - distanceKm(point, b.coordenadas),
      )
    : [...stores];
}
function initStoreExplorer() {
  selectedOrigin = null;
  resetStoreHighlight();
  bindExplorerHighlight(document.querySelector(".explorer-results"));
  const update = (point) => {
    selectedOrigin = point;
    storeMap.resetPending();
    resetStoreHighlight();
    const ordered = orderedStores(point),
      nearest = point ? ordered.find(coordinates) : null;
    const summary = document.querySelector("#explorer-summary"),
      reset = document.querySelector("#explorer-reset");
    document.querySelector("#nearest-result").innerHTML = "";
    document.querySelector("#store-results").innerHTML = ordered
      .map(explorerCard)
      .join("");
    const originName = point
      ? String(point.title || point.label).slice(0, 80)
      : "";
    summary.textContent = nearest
      ? `${nearest.nome} fica mais perto de ${originName}. ${stores.length} lojas por distância.`
      : `${stores.length} lojas para conhecer`;
    reset.hidden = !point;
    document.querySelector("#explorer-map-note").innerHTML =
      `${icon("target")}${point ? "Todas as lojas, por distância. Distâncias em linha reta; o percurso pode variar." : "Escolha uma loja para ver a morada e o percurso."}`;
    motion?.refresh();
    makeMap("map", ordered);
  };
  document.querySelector("#explorer-reset").onclick = () =>
    document.querySelector("#location-clear").click();
  locationCleanup = initLocation(
    {
      ...cfg.geocodificacao,
      storeLocations: stores,
      storeCoordinates: stores.filter(coordinates).map((s) => s.coordenadas),
    },
    t.proximidade,
    update,
  );
  const query = new URLSearchParams(location.search).get("morada");
  if (query) {
    const input = document.querySelector("#location-query");
    input.value = query.slice(0, 160);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  makeMap("map", stores);
}
function sourceNote(s) {
  return `<details class="source-note"><summary>${e(t.lojas.fonte)}</summary><p>${e(s.notaDados)}</p><ul>${(Array.isArray(s.fontes) ? s.fontes : []).map((f) => `<li><a href="${e(safeUrl(f.url))}" target="_blank" rel="noopener">${e(f.nome)}</a> — ${e(f.campos)}</li>`).join("")}</ul></details>`;
}
function contact(value, type, label) {
  return known(value)
    ? `<a class="contact-detail" href="${type}:${e(type === "tel" ? value.replace(/[^+\d]/g, "") : value)}">${icon(type === "tel" ? "phone" : "arrow")}<span><small>${e(label)}</small>${e(value)}</span></a>`
    : "";
}
function storeServices(s) {
  const services = (s.servicos || [])
    .map((id) => cfg.servicosCatalogo.find((service) => service.id === id))
    .filter(Boolean);
  if (!services.length) return "";
  return `<section class="detail-block store-services"><span class="eyebrow">${e(t.servicos.etiqueta)}</span><h2>${br(t.servicos.titulo)}</h2><div class="about-values service-list">${services.map((service) => `<span>${icon(service.icone)}${e(service.nome)}</span>`).join("")}</div></section>`;
}
function storePhotos(s) {
  const photos = (s.fotos || []).filter(
    (photo) => photo && known(photo.src) && safeUrl(photo.src) !== "#",
  );
  if (!photos.length) return "";
  return `<section class="detail-block detail-gallery"><h2>${e(t.lojas.galeria)}</h2>${galleryMarkup({ ...cfg.galeriaHorizonte, titulo: `${t.lojas.galeria} · ${s.nome}`, fotos: photos }, e)}</section>`;
}
function detail(s) {
  if (!s) {
    shell(
      `<section class="wrap section"><h1>${e(t.lojas.naoEncontrada)}</h1>${button(t.lojas.regresso, "./#lojas")}</section>`,
    );
    return;
  }
  metadata(`${s.nome} · ${cfg.marca.nome}`, s.descricao);
  const h = storeSchedule(s);
  shell(
    `<section class="detail-banner"><div class="wrap"><a class="breadcrumb" href="./#lojas">${icon("arrow")} Todas as lojas</a><div class="detail-heading"><div><span class="eyebrow">A SUA MARCO HORIZONTE</span><h1>${e(s.nome)}</h1><p>${e(s.descricao)}</p></div><div>${statusMarkup(s)}${favoriteButton(s)}</div></div></div></section><section class="wrap detail"><div class="detail-grid"><div class="detail-information"><div class="detail-block"><span class="eyebrow">ENCONTRE-NOS AQUI</span><h2>${e(t.lojas.morada)}</h2><p class="detail-address">${e(address(s))}</p>${s.moradaPendente ? `<p class="map-note">${e(s.moradaPendente)}</p>` : ""}<div class="hero-actions">${button("Obter direções ↗", directions(s), "orange", "arrow")}${callMarkup(s, icon)}</div><p class="external-note">Abre o Google Maps, um serviço externo. A sua localização não é enviada por este site.</p></div><div class="detail-block"><h2>${e(t.lojas.horario)}</h2><table class="hours"><tbody>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<tr><td>${e(t.lojas.dias[d])}</td><td>${hours(h.semana[d])}</td></tr>`).join("")}</tbody></table>${!h.feriadosConfirmados ? `<p class="map-note">${e(t.lojas.feriados)}</p>` : ""}${
      Object.keys(h.excecoes).length
        ? `<h3>${e(t.lojas.excecoes)}</h3>${Object.entries(h.excecoes)
            .map(([date, slots]) => `<p>${e(date)}: ${hours(slots)}</p>`)
            .join("")}`
        : ""
    }</div>${s.confirmada ? contact(s.email, "mailto", t.lojas.email) : ""}${storeServices(s)}${sourceNote(s)}</div><div class="detail-map">${coordinates(s) ? `<div class="map-card-heading"><span>${icon("pin")}${e(s.nome)}</span></div><p class="map-provider-note">O OpenStreetMap recebe o IP e a área do mapa. <a href="./privacidade/">Privacidade</a></p><div id="mini-map" class="map" role="region" aria-label="${e(s.nome)}"></div><div class="map-card-footer">${button("Abrir percurso no Google Maps", directions(s), "outline", "arrow")}</div>` : `<div class="map-pending">${icon("pin")}<h3>${e(s.nome)}</h3><p>${e(t.lojas.coordenadasPendentes)}</p>${button(t.lojas.pesquisarMapa, s.mapsPesquisa, "outline")}</div>`}</div></div>${storePhotos(s)}<div class="detail-next"><span>Mais lojas. A mesma proximidade.</span>${button("Explorar outras lojas", "./#lojas", "outline")}</div></section>`,
  );
  makeMap("mini-map", [s]);
  if (s.fotos?.length) initGallery({ ...cfg.galeriaHorizonte, fotos: s.fotos });
  schema(s);
}
function hours(slots) {
  return !Array.isArray(slots)
    ? "Por confirmar"
    : slots.length
      ? slots.map((x) => x.map(e).join(" – ")).join(" / ")
      : e(t.ui.fechadoDia);
}
function metadata(title, description) {
  document.title = title;
  document.querySelector('meta[name="description"]').content = description;
  document.querySelector('meta[property="og:title"]').content = title;
  document.querySelector('meta[property="og:description"]').content =
    description;
}
function schema(s) {
  const data = {
    "@context": "https://schema.org",
    "@type": "GroceryStore",
    name: `${cfg.marca.nome} — ${s.nome}`,
    description: s.descricao,
  };
  if (known(s.morada) && !s.moradaPendente)
    data.address = {
      "@type": "PostalAddress",
      streetAddress: s.morada,
      addressCountry: "PT",
    };
  if (known(s.telefone)) data.telephone = s.telefone;
  if (coordinates(s))
    data.geo = {
      "@type": "GeoCoordinates",
      latitude: s.coordenadas.lat,
      longitude: s.coordenadas.lng,
    };
  const names = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  data.openingHoursSpecification = Object.entries(storeSchedule(s).semana).flatMap(
    ([d, slots]) =>
      Array.isArray(slots)
        ? slots.map(([opens, closes]) => ({
            "@type": "OpeningHoursSpecification",
            dayOfWeek: `https://schema.org/${names[d]}`,
            opens,
            closes,
          }))
        : [],
  );
  const script = document.createElement("script");
  script.type = "application/ld+json";
  script.textContent = JSON.stringify(data);
  document.head.append(script);
}
async function openFlyer(demo) {
  if (!demo && !leafletActive(flyer)) return;
  const displayed = demo ? publicDemoFlyer() : flyer,
    text = demo
      ? { ...t, ui: { ...t.ui, demo: "PDF disponível para consulta" } }
      : t;
  try {
    const { openViewer } = await import("./viewer.js?v=20261014-r2");
    await openViewer(displayed, text, icon);
  } catch {
    const url = safeUrl(displayed?.caminho);
    if (url !== "#") window.open(url, "_blank", "noopener");
  }
}
try {
  [cfg, stores, flyer] = await Promise.all(
    ["config", "lojas", "folheto"].map(async (name) => {
      const r = await fetch(`data/${name}.json`, { cache: "no-store" });
      if (!r.ok) throw Error(r.status);
      return r.json();
    }),
  );
  let localContentWarning = "";
  if (cfg.contentMode !== "server") {
    stores = applyStoreOverrides(stores);
    localContentWarning = getContentDiagnostics().message;
  }
  t = cfg.textos;
  storeMap = createStoreMap({
    cfg,
    stores,
    t,
    icon,
    statusMarkup,
    button,
    storeUrl,
    directions,
    address,
    favoriteButton,
    photoMarkup,
  });
  try {
    const local = cfg.contentMode === "server" ? null : await readFlyer();
    if (local?.blob) flyer = { ...local, demo: flyer.demo };
  } catch {
    localContentWarning += " Não foi possível ler o folheto guardado neste navegador. Está disponível o conteúdo de origem; a cópia local foi preservada.";
  }
  metadata(cfg.seo.titulo, cfg.seo.descricao);
  const q = new URLSearchParams(location.search);
  if (q.has("loja")) detail(stores.find((s) => s.slug === q.get("loja")));
  else if (explorerRedirect(q)) location.replace(explorerRedirect(q));
  else home();
  if (localContentWarning) {
    const notice = document.createElement("p");
    notice.className = "wrap local-content-notice";
    notice.setAttribute("role", "status");
    notice.textContent = localContentWarning + " A área de gestão permite verificar e recuperar os dados locais.";
    document.querySelector("main")?.prepend(notice);
  }
  statusTimer = setInterval(() => {
    document.querySelectorAll("[data-status]").forEach((el) => {
      const s = stores.find((s) => s.id === el.dataset.status);
      if (!s) return;
      const status = openingStatus(s);
      el.textContent = t.lojas[status];
      el.classList.remove("aberto", "fechado", "desconhecido");
      el.classList.add(status);
    });
  }, 60000);
  if (location.hash) {
    const restoreAnchor = () => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant", block: "start" });
    if (document.documentElement.classList.contains("mh-transition-pending")) {
      document.addEventListener("mh:page-ready", restoreAnchor, { once: true, signal: pageEvents.signal });
    } else requestAnimationFrame(restoreAnchor);
  }
} catch (error) {
  root.innerHTML =
    '<p class="loading" role="alert">Não foi possível carregar o conteúdo. Atualize a página ou verifique os ficheiros de dados.</p>';
  root.removeAttribute("aria-busy");
  console.error(error);
}

window.addEventListener("pagehide", () => {
  clearInterval(statusTimer);
  pageEvents.abort();
  motion?.destroy();
  locationCleanup?.();
  flyerCleanup?.();
  cleanupGallery();
  closeStoreContact();
  releaseMap();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});

window.addEventListener("storage", event => {
  if (event.key === "mh-favorites" || event.key === null) {
    favorites.sync();
    updateFavorites();
  }
});
