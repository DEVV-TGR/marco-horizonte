import { esc as e, coordinates, loadScript } from "./utils.js?v=20261014-r2";

// One controller owns a map's markers, observers, asynchronous requests and selection.
export function createStoreMap(context) {
  const {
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
  } = context;
  let activeMap,
    markersLayer,
    markersClustered = false,
    mapHost,
    mapRequest = 0,
    leafletPromise,
    clusterPromise,
    mapResizeObserver,
    mapFit,
    pendingMapFocus,
    mapFocusRequest = 0;
  const markerLookup = new Map();
  const deferredMaps = new Map();
  let selectedStoreId = null,
    hoverStoreId = null,
    focusedStoreId = null;
  function releaseMap() {
    mapRequest++;
    mapFocusRequest++;
    for (const entry of deferredMaps.values()) entry.observer.disconnect();
    deferredMaps.clear();
    mapResizeObserver?.disconnect();
    activeMap?.remove();
    activeMap = markersLayer = mapHost = undefined;
    markersClustered = false;
    markerLookup.clear();
    mapFit = undefined;
    pendingMapFocus = null;
  }
  function mapToolbar() {
    return `<div class="map-card-heading"><span>${icon("pin")} Explore o mapa</span><div><button class="icon-btn" id="map-reset" aria-label="Mostrar as lojas dos resultados no mapa">${icon("target")}</button><button class="icon-btn" id="map-expand" aria-label="Expandir mapa" aria-pressed="false">${icon("expand")}</button></div></div>${mapProviderNote()}`;
  }
  function mapProviderNote() {
    return `<p class="map-provider-note">O OpenStreetMap recebe o IP e a área do mapa. <a href="./privacidade/">Privacidade</a></p>`;
  }
  async function optionalClusters() {
    if (window.L.markerClusterGroup) return true;
    if (!document.querySelector("#leaflet-cluster-css")) {
      const link = document.createElement("link");
      link.id = "leaflet-cluster-css";
      link.rel = "stylesheet";
      link.href = new URL(
        "../assets/vendor/leaflet-cluster/MarkerCluster.css",
        import.meta.url,
      ).href;
      document.head.append(link);
    }
    clusterPromise ||= loadScript(
      new URL(
        "../assets/vendor/leaflet-cluster/leaflet.markercluster.js",
        import.meta.url,
      ).href,
    )
      .then(() => true)
      .catch(() => false);
    let timer;
    try {
      return await Promise.race([
        clusterPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), 2500);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  function markerLayer(L, clustered) {
    return clustered
      ? L.markerClusterGroup({
          maxClusterRadius: 35,
          disableClusteringAtZoom: 14,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: false,
          animate: !matchMedia("(prefers-reduced-motion: reduce)").matches,
          iconCreateFunction: (cluster) => {
            const count = cluster.getChildCount();
            cluster.options.title = `${count} lojas. Aproximar mapa.`;
            return L.divIcon({
              className: "brand-map-cluster",
              html: `<span>${count}</span>`,
              iconSize: [44, 44],
              iconAnchor: [22, 22],
            });
          },
        })
      : L.layerGroup();
  }
  async function makeMap(id, list, { immediate = false } = {}) {
    const el = document.getElementById(id),
      request = ++mapRequest;
    if (!el) return;
    // Load automatically when visible; this delays requests without treating scrolling as consent.
    if (!immediate && mapHost !== el && typeof IntersectionObserver === "function") {
      const pending = deferredMaps.get(el);
      if (pending) {
        pending.list = list;
        return;
      }
      const entry = { list, observer: null };
      entry.observer = new IntersectionObserver((entries) => {
        if (!entries.some((item) => item.isIntersecting) || deferredMaps.get(el) !== entry) return;
        entry.observer.disconnect();
        deferredMaps.delete(el);
        if (el.isConnected) void makeMap(id, entry.list, { immediate: true });
      });
      deferredMaps.set(el, entry);
      el.innerHTML = `<div class="map-loading" role="status">A carregar mapa…</div>`;
      entry.observer.observe(el);
      return;
    }
    try {
      if (!window.L) {
        if (!document.querySelector("#leaflet-css")) {
          const link = document.createElement("link");
          link.id = "leaflet-css";
          link.rel = "stylesheet";
          link.href = new URL(
            "../assets/vendor/leaflet/leaflet.css",
            import.meta.url,
          ).href;
          document.head.append(link);
        }
        leafletPromise ||= loadScript(
          new URL("../assets/vendor/leaflet/leaflet.js", import.meta.url).href,
        ).catch((error) => {
          leafletPromise = null;
          throw error;
        });
        await leafletPromise;
      }
      const points = list.filter(coordinates);
      if (id !== "map" && points.length > 1) await optionalClusters();
      if (request !== mapRequest || !el.isConnected) return;
      const L = window.L,
        useClusters =
          id !== "map" &&
          points.length > 1 &&
          typeof L.markerClusterGroup === "function";
      if (mapHost !== el) {
        mapResizeObserver?.disconnect();
        activeMap?.remove();
        el.innerHTML = "";
        activeMap = L.map(el, {
          scrollWheelZoom: false,
          zoomControl: false,
          zoomSnap: id === "map" ? 0.25 : 1,
        }).setView(cfg.mapa.centro, cfg.mapa.zoom);
        mapHost = el;
        L.control
          .zoom({
            position: "bottomright",
            zoomInTitle: t.ui.mapZoomIn,
            zoomOutTitle: t.ui.mapZoomOut,
          })
          .addTo(activeMap);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(activeMap);
        markersLayer = undefined;
        markersClustered = false;
        activeMap.on("popupopen", (event) => {
          const close = event.popup
            .getElement()
            ?.querySelector(".leaflet-popup-close-button");
          close?.setAttribute("aria-label", "Fechar informação");
          close?.setAttribute("title", "Fechar");
        });
        if ("ResizeObserver" in window) {
          const map = activeMap;
          let width = el.clientWidth,
            height = el.clientHeight;
          mapResizeObserver = new ResizeObserver(() => {
            map.invalidateSize();
            const resized =
              Math.abs(el.clientWidth - width) > 8 ||
              Math.abs(el.clientHeight - height) > 8;
            width = el.clientWidth;
            height = el.clientHeight;
            if (resized) mapFit?.({ preserveSelection: true });
          });
          mapResizeObserver.observe(el);
        }
      }
      const map = activeMap;
      mapFocusRequest++;
      map.stop();
      map.closePopup();
      if (!markersLayer || markersClustered !== useClusters) {
        if (markersLayer) map.removeLayer(markersLayer);
        markersLayer = markerLayer(L, useClusters).addTo(map);
        markersClustered = useClusters;
      }
      markersLayer.clearLayers();
      markerLookup.clear();
      points.forEach((s) => {
        const { lat, lng } = s.coordenadas,
          number = stores.indexOf(s) + 1;
        const size = id === "map" ? [30, 34] : [40, 48],
          anchor = id === "map" ? [15, 31] : [20, 45];
        const marker = L.marker([lat, lng], {
          title: s.nome,
          alt: `Loja ${s.nome}`,
          icon: L.divIcon({
            className: `brand-map-marker${id === "map" ? " explorer-map-marker" : ""}`,
            html: `<span>${String(number).padStart(2, "0")}</span>`,
            iconSize: size,
            iconAnchor: anchor,
            popupAnchor: [0, -42],
          }),
        });
        if (id !== "map")
          marker.bindPopup(
            `<div class="map-popup"><span class="eyebrow">MARCO HORIZONTE</span><strong>${e(s.nome)}</strong>${statusMarkup(s)}<p>${e(address(s))}</p><div>${button("Conhecer loja", storeUrl(s), "", "arrow")}<a href="${e(directions(s))}" target="_blank" rel="noopener noreferrer">Direções ${icon("arrow")}</a></div></div>`,
            { maxWidth: 280, minWidth: 230 },
          );
        markerLookup.set(s.id, marker);
        bindMarkerHighlight(marker, s.id);
        marker.addTo(markersLayer);
      });
      const fit = ({ preserveSelection = false } = {}) => {
        mapFocusRequest++;
        if (!preserveSelection) resetStoreHighlight();
        map.closePopup();
        // Only public store coordinates determine third-party tile requests.
        // Searched addresses and device coordinates stay in the distance calculator.
        const bounds = points.map((s) => [s.coordenadas.lat, s.coordenadas.lng]);
        map.stop();
        if (bounds.length)
          map.fitBounds(bounds, {
            padding: id === "map" ? [24, 24] : [40, 40],
            maxZoom: id === "map" ? 12 : 14,
            animate: false,
          });
        else map.setView(cfg.mapa.centro, cfg.mapa.zoom, { animate: false });
      };
      mapFit = fit;
      fit();
      const reset = document.querySelector("#map-reset"),
        expand = document.querySelector("#map-expand");
      if (reset) reset.onclick = () => mapFit?.();
      if (expand)
        expand.onclick = () => {
          const panel = document.querySelector(".map-panel");
          if (!panel) return;
          const expanded = panel.classList.toggle("map-expanded");
          expand.setAttribute("aria-pressed", String(expanded));
          expand.setAttribute(
            "aria-label",
            expanded ? "Reduzir mapa" : "Expandir mapa",
          );
        const frameRequest = mapRequest;
        requestAnimationFrame(() => {
          if (map !== activeMap || frameRequest !== mapRequest || !el.isConnected) return;
          map.invalidateSize();
          mapFit?.();
        });
        };
      if (pendingMapFocus) {
        const id = pendingMapFocus;
        pendingMapFocus = null;
        focusStore(id);
      }
    } catch (error) {
      if (request !== mapRequest) return;
      if (mapHost === el) {
        mapResizeObserver?.disconnect();
        activeMap?.remove();
        activeMap = markersLayer = mapHost = undefined;
        markersClustered = false;
        markerLookup.clear();
      }
      mapFit = undefined;
      const reset = document.querySelector("#map-reset"),
        expand = document.querySelector("#map-expand");
      if (reset) reset.onclick = null;
      if (expand) expand.onclick = null;
      el.innerHTML = `<div class="map-error">${icon("pin")}<p>${e(t.lojas.mapaErro)}</p><button class="btn outline" id="map-retry">Tentar novamente</button></div>`;
      el.querySelector("#map-retry").onclick = () => makeMap(id, list);
    }
  }
  function renderStoreHighlight() {
    const id = hoverStoreId || focusedStoreId || selectedStoreId;
    document.querySelectorAll(".explorer-store[data-store]").forEach((el) => {
      el.classList.toggle("is-highlighted", el.dataset.store === id);
      el.querySelector?.(".store-select")?.setAttribute(
        "aria-pressed",
        String(el.dataset.store === selectedStoreId),
      );
    });
    markerLookup.forEach((marker, storeId) => {
      const highlighted = storeId === id;
      marker.getElement()?.classList.toggle("is-highlighted", highlighted);
      marker.getElement()?.setAttribute("aria-pressed", String(storeId === selectedStoreId));
      marker.setZIndexOffset?.(highlighted ? 1000 : 0);
    });
  }
  function renderStoreSelection() {
    const panel = document.querySelector("#map-selection");
    if (!panel) return;
    const s = stores.find((store) => store.id === selectedStoreId);
    panel.hidden = !s;
    panel.innerHTML = s
      ? `<div class="map-selection-heading">${photoMarkup(s, icon)}<div><span class="eyebrow">A SUA LOJA</span><h3>${e(s.nome)}</h3></div>${statusMarkup(s)}${favoriteButton(s)}<button type="button" class="icon-btn" data-clear-map-store aria-label="Fechar informação de ${e(s.nome)}">${icon("close")}</button></div><p class="map-selection-address">${icon("pin")}<span>${e(address(s))}</span></p><div class="map-selection-actions">${button("Conhecer loja", storeUrl(s), "outline", "arrow")}${button("Obter direções ↗", directions(s), "orange", "arrow")}</div><p class="external-note">Abre o Google Maps. Sem envio automático da sua localização.</p>`
      : "";
    const note = document.querySelector("#explorer-map-note");
    if (note) note.hidden = !!s;
  }
  function revealStoreSelection(id) {
    if (!matchMedia("(max-width: 720px)").matches) return;
    requestAnimationFrame(() => {
      const panel = document.querySelector("#map-selection");
      if (id !== selectedStoreId || !panel || panel.hidden) return;
      const headerBottom =
          document.querySelector(".header")?.getBoundingClientRect?.()
            ?.bottom || 0,
        layout = document.querySelector(".explorer-layout"),
        layoutBounds = layout?.getBoundingClientRect?.();
      const target =
        layoutBounds &&
        layoutBounds.height <= innerHeight - headerBottom - 8 &&
        !document.querySelector(".explorer-map.map-expanded")
          ? layout
          : panel;
      const bounds = target.getBoundingClientRect?.();
      if (
        bounds &&
        (bounds.bottom > innerHeight - 8 || bounds.top < headerBottom + 6)
      )
        target.scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
          block: "nearest",
        });
    });
  }
  function highlightStore(id) {
    selectedStoreId = id;
    renderStoreHighlight();
    renderStoreSelection();
    revealStoreSelection(id);
  }
  function hoverStore(id) {
    if (hoverStoreId === id) return;
    hoverStoreId = id;
    renderStoreHighlight();
  }
  function focusStoreHighlight(id) {
    if (focusedStoreId === id) return;
    focusedStoreId = id;
    renderStoreHighlight();
  }
  function resetStoreHighlight() {
    selectedStoreId = hoverStoreId = focusedStoreId = null;
    renderStoreHighlight();
    renderStoreSelection();
  }
  function bindMarkerHighlight(marker, id) {
    let keyboardEvents;
    const attach = () => {
      keyboardEvents?.abort();
      const el = marker.getElement();
      if (!el) return;
      el.setAttribute(
        "aria-label",
        `Loja ${stores.find((s) => s.id === id)?.nome || ""}`,
      );
      keyboardEvents = new AbortController();
      el.addEventListener("focusin", () => focusStoreHighlight(id), {
        signal: keyboardEvents.signal,
      });
      el.addEventListener("keydown", event => {
        if (!["Enter", " "].includes(event.key) || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        highlightStore(id);
        if (mapHost && mapHost.id !== "map") marker.openPopup();
      }, { signal: keyboardEvents.signal });
      el.addEventListener(
        "focusout",
        (ev) => {
          if (!el.contains(ev.relatedTarget) && focusedStoreId === id)
            focusStoreHighlight(null);
        },
        { signal: keyboardEvents.signal },
      );
      renderStoreHighlight();
    };
    marker.on("add", attach).on("remove", () => {
      keyboardEvents?.abort();
      if (hoverStoreId === id) hoverStore(null);
      if (focusedStoreId === id) focusStoreHighlight(null);
    });
    marker.on("mouseover", (ev) => {
      if (ev.originalEvent?.pointerType === "touch") return;
      hoverStore(id);
    });
    marker.on("mouseout", (ev) => {
      if (marker.getElement()?.contains(ev.originalEvent?.relatedTarget))
        return;
      if (hoverStoreId === id) hoverStore(null);
    });
    marker.on("click", () => highlightStore(id));
  }
  function bindExplorerHighlight(results) {
    const cardFor = (node) => {
      const card = node?.closest?.(".explorer-store[data-store]");
      return card && results.contains(card) ? card : null;
    };
    results.addEventListener("pointerover", (ev) => {
      if (ev.pointerType === "touch") return;
      const card = cardFor(ev.target);
      if (card) hoverStore(card.dataset.store);
    });
    results.addEventListener("pointerout", (ev) => {
      if (ev.pointerType === "touch") return;
      const card = cardFor(ev.target);
      if (!card || card.contains(ev.relatedTarget)) return;
      if (hoverStoreId === card.dataset.store)
        hoverStore(cardFor(ev.relatedTarget)?.dataset.store || null);
    });
    results.addEventListener("focusin", (ev) => {
      const card = cardFor(ev.target);
      if (card) focusStoreHighlight(card.dataset.store);
    });
    results.addEventListener("focusout", (ev) => {
      const card = cardFor(ev.target);
      if (!card || card.contains(ev.relatedTarget)) return;
      if (focusedStoreId === card.dataset.store)
        focusStoreHighlight(cardFor(ev.relatedTarget)?.dataset.store || null);
    });
  }
  function focusStore(id) {
    const explorer = document.querySelector(".explorer-layout");
    highlightStore(id);
    const marker = markerLookup.get(id);
    if (!marker) {
      pendingMapFocus = id;
      return;
    }
    const map = activeMap,
      request = ++mapFocusRequest;
    const show = () => {
      if (request !== mapFocusRequest || map !== activeMap) return;
      map.invalidateSize();
      const animate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (explorer) {
        if (map.getBounds && !map.getBounds().contains(marker.getLatLng()))
          map.panTo(marker.getLatLng(), { animate });
      } else {
        map.setView(marker.getLatLng(), 14, { animate });
        marker.openPopup();
      }
    };
    const reveal = () => {
      if (request !== mapFocusRequest || map !== activeMap) return;
      if (markersClustered) markersLayer.zoomToShowLayer(marker, show);
      else show();
    };
    if (explorer) requestAnimationFrame(reveal);
    else reveal();
    if (explorer && !matchMedia("(max-width: 720px)").matches) {
      const bounds = mapHost.getBoundingClientRect?.();
      if (bounds && (bounds.top > innerHeight - 100 || bounds.bottom < 100))
        document
          .querySelector(".explorer-map")
          ?.scrollIntoView({
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "instant"
              : "smooth",
            block: "nearest",
          });
    }
  }

  return {
    makeMap,
    mapToolbar,
    bindExplorerHighlight,
    focusStore,
    resetStoreHighlight,
    get selectedId() {
      return selectedStoreId;
    },
    resetPending() {
      pendingMapFocus = null;
    },
    closePopup() {
      activeMap?.closePopup();
    },
    invalidate() {
      activeMap?.invalidateSize();
    },
    release: releaseMap,
  };
}
