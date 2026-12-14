import { safeUrl } from './utils.js?v=20261014-r2';
import { pdfLibrary, quietDestroy } from './pdf-service.js?v=20261014-r2';
const MAX_PIXELS = 1800000;
const hosts = new WeakMap();

/** Renders a lazy first-page PNG. Returns an idempotent cleanup function. */
export function initFlyerPreview(flyer, host) {
  if (!host?.isConnected || typeof host.replaceChildren !== 'function') return () => {};
  hosts.get(host)?.cleanup();

  let cancelled = false, started = false, ready = false;
  let visibilityObserver, removalObserver, timeout;
  let loadingTask, pdf, renderTask, localUrl, canvas;

  const control = { cleanup };
  hosts.set(host, control);
  host.setAttribute('aria-busy', 'true');
  host.dataset.previewState = 'waiting';

  function releaseDocument() {
    quietDestroy(pdf || loadingTask);
    pdf = loadingTask = null;
    if (localUrl) { URL.revokeObjectURL(localUrl); localUrl = null; }
    if (canvas) { canvas.width = canvas.height = 1; canvas = null; }
  }

  function stopWatching() {
    clearTimeout(timeout);
    visibilityObserver?.disconnect();
    removalObserver?.disconnect();
    visibilityObserver = removalObserver = null;
  }

  function cleanup() {
    if (cancelled) return;
    cancelled = true;
    stopWatching();
    try { renderTask?.cancel(); } catch {}
    renderTask = null;
    releaseDocument();
    if (hosts.get(host) === control) {
      hosts.delete(host);
      host.setAttribute('aria-busy', 'false');
    }
  }

  function connected() { return !cancelled && host.isConnected && hosts.get(host) === control; }

  function fallback() {
    if (!connected()) return;
    const message = document.createElement('span');
    message.className = 'flyer-preview-fallback';
    message.setAttribute('role', 'status');
    message.textContent = 'Pré-visualização indisponível. Abra o folheto para consultar o PDF.';
    host.replaceChildren(message);
    host.dataset.previewState = 'error';
    host.setAttribute('aria-busy', 'false');
  }

  async function render() {
    if (started || !connected()) return;
    started = true;
    visibilityObserver?.disconnect();
    visibilityObserver = null;
    host.dataset.previewState = 'loading';
    timeout = setTimeout(() => { fallback(); cleanup(); }, 25000);

    try {
      const local = flyer?.blob instanceof Blob;
      if (local && flyer.blob.size > 30 * 1024 * 1024) throw new Error('PDF too large');
      const path = local ? null : safeUrl(flyer?.caminho);
      if (!local && path === '#') throw new Error('Invalid PDF path');
      const library = await pdfLibrary();
      if (!connected()) return;
      if (local) localUrl = URL.createObjectURL(flyer.blob);
      const task = library.getDocument({ url: localUrl || path, isEvalSupported: false });
      loadingTask = task;
      task.onPassword = () => quietDestroy(task);
      pdf = await task.promise;
      if (!connected()) { quietDestroy(pdf); return; }

      const page = await pdf.getPage(1);
      if (!connected()) return;
      const original = page.getViewport({ scale: 1 });
      if (!Number.isFinite(original.width) || !Number.isFinite(original.height) || original.width <= 0 || original.height <= 0) {
        throw new Error('Invalid PDF dimensions');
      }
      const width = Math.min(1280, Math.max(640, (host.getBoundingClientRect().width || 640) * Math.min(globalThis.devicePixelRatio || 1, 2)));
      const scale = Math.min(1.7, width / original.width, Math.sqrt(MAX_PIXELS / (original.width * original.height)));
      const viewport = page.getViewport({ scale });
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      await renderTask.promise;
      renderTask = null;
      if (!connected()) return;

      const image = document.createElement('img');
      image.className = 'flyer-cover-image';
      image.alt = `Primeira página do folheto${flyer?.titulo ? `: ${flyer.titulo}` : ''}`;
      image.width = canvas.width;
      image.height = canvas.height;
      image.decoding = 'async';
      image.src = canvas.toDataURL('image/png');
      if (typeof image.decode === 'function') await image.decode();
      else await new Promise((resolve, reject) => {
        if (image.complete && image.naturalWidth) resolve();
        else { image.onload = resolve; image.onerror = reject; }
      });
      if (!connected()) return;

      const ratio = original.width / original.height;
      host.style.setProperty('--flyer-cover-ratio', String(ratio));
      host.style.aspectRatio = String(ratio);
      host.classList.toggle('is-landscape', ratio > 1);
      host.replaceChildren(image);
      host.dataset.previewState = 'ready';
      host.setAttribute('aria-busy', 'false');
      ready = true;
      page.cleanup();
    } catch {
      if (!cancelled) fallback();
    } finally {
      releaseDocument();
      stopWatching();
      if (!ready && hosts.get(host) === control) hosts.delete(host);
    }
  }

  if (typeof MutationObserver === 'function' && document.documentElement) {
    removalObserver = new MutationObserver(() => { if (!host.isConnected) cleanup(); });
    removalObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (typeof IntersectionObserver === 'function') {
    visibilityObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void render();
    }, { rootMargin: '160px 0px', threshold: 0.01 });
    visibilityObserver.observe(host);
  } else void render();
  return cleanup;
}
