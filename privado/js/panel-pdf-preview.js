import { safeUrl } from './utils.js?v=20261014-r2';
import { pdfLibrary, quietDestroy } from './pdf-service.js?v=20261014-r2';

const controls = new WeakMap();
const pending = new Set();
const cache = new Map();
const MAX_PIXELS = 1800000;

function discard(entry) { entry.canvas.width = entry.canvas.height = 0; }

function cachePage(key, entry) {
  if (!cache.has(key)) cache.set(key, new Map());
  const pages = cache.get(key);
  if (pages.has(entry.page)) discard(pages.get(entry.page));
  pages.set(entry.page, entry);
  while (pages.size > 4) { const number = pages.keys().next().value; discard(pages.get(number)); pages.delete(number); }
  while (cache.size > 6 || [...cache.values()].reduce((total, value) => total + value.size, 0) > 12) {
    const oldest = cache.keys().next().value, first = cache.get(oldest), number = first.keys().next().value;
    discard(first.get(number)); first.delete(number);
    if (!first.size) cache.delete(oldest);
  }
}

export function stopPanelPreviews({ clearCache = false } = {}) {
  for (const cleanup of [...pending]) cleanup();
  if (clearCache) { for (const pages of cache.values()) for (const entry of pages.values()) discard(entry); cache.clear(); }
}

/** A cover owns its PDF resources; replacing the view cancels its previous work. */
export async function renderPanelCover(value, target, pageNumber = 1, { onPage, onError, fallbackHTML = '' } = {}) {
  if (!target?.isConnected) return;
  controls.get(target)?.();
  let cancelled = false, task, pdf, renderTask, canvas, timeout, observer;
  const key = value?.blob || value?.caminho;
  const connected = () => !cancelled && target.isConnected && controls.get(target) === cleanup;
  function cleanup() {
    if (cancelled) return;
    cancelled = true;
    clearTimeout(timeout);
    observer?.disconnect();
    try { renderTask?.cancel(); } catch { /* Already finished. */ }
    quietDestroy(pdf || task);
    if (canvas) { canvas.width = canvas.height = 0; canvas = null; }
    pending.delete(cleanup);
    if (controls.get(target) === cleanup) controls.delete(target);
  }
  function fallback() { if (connected()) { target.innerHTML = fallbackHTML; onError?.(); } }
  function paint(entry) {
    if (!connected()) return;
    const image = document.createElement('canvas');
    image.width = entry.canvas.width; image.height = entry.canvas.height;
    image.getContext('2d').drawImage(entry.canvas, 0, 0);
    image.setAttribute('role', 'img'); image.setAttribute('aria-label', `Página ${entry.page} de ${entry.numPages} do folheto`);
    target.style.setProperty('--pdf-ratio', String(entry.ratio));
    target.classList.toggle('landscape', entry.ratio > 1);
    target.replaceChildren(image);
    onPage?.(entry);
  }
  controls.set(target, cleanup); pending.add(cleanup);
  if (typeof MutationObserver === 'function' && document.documentElement) {
    observer = new MutationObserver(() => { if (!target.isConnected) cleanup(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  timeout = setTimeout(() => { fallback(); cleanup(); }, 25000);
  try {
    const cached = cache.get(key)?.get(pageNumber);
    if (cached) { paint(cached); return; }
    const library = await pdfLibrary();
    if (!connected()) return;
    const bytes = value?.blob instanceof Blob ? new Uint8Array(await value.blob.arrayBuffer()) : null;
    if (!connected()) return;
    const path = safeUrl(value?.caminho ? new URL(value.caminho.replace(/^\//, ''), new URL('../', import.meta.url)).href : null);
    if (!bytes && path === '#') throw new Error('Invalid PDF path');
    task = library.getDocument(bytes ? { data: bytes, isEvalSupported: false } : { url: path, isEvalSupported: false });
    task.onPassword = () => quietDestroy(task);
    pdf = await task.promise;
    if (!connected()) { quietDestroy(pdf); return; }
    const number = Math.min(pdf.numPages, Math.max(1, pageNumber));
    const page = await pdf.getPage(number);
    if (!connected()) return;
    const original = page.getViewport({ scale: 1 });
    if (!(original.width > 0) || !(original.height > 0)) throw new Error('Invalid PDF dimensions');
    const viewport = page.getViewport({ scale: Math.min(1.5, 1200 / original.width, Math.sqrt(MAX_PIXELS / (original.width * original.height))) });
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height));
    renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
    await renderTask.promise;
    renderTask = null;
    if (!connected()) return;
    const entry = { canvas, ratio: original.width / original.height, numPages: pdf.numPages, page: number };
    canvas = null;
    cachePage(key, entry); paint(entry); page.cleanup();
  } catch { fallback(); }
  finally { cleanup(); }
}
