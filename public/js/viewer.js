import { esc as escape, safeUrl } from './utils.js?v=20261014-r2';
import { formatDate } from './format-date.js?v=20261229-r1';
import { pdfLibrary, quietDestroy } from './pdf-service.js?v=20261014-r2';

let viewerCleanup;
export function closeViewer() { viewerCleanup?.(); }

export async function openViewer(flyer, texts, icon) {
  if (!flyer || document.querySelector('.viewer[open]')) return;
  const ui = texts.ui;
  const localUrl = flyer.blob instanceof Blob ? URL.createObjectURL(flyer.blob) : null;
  let source = '#';
  if (typeof flyer.caminho === 'string' && flyer.caminho.trim() && flyer.caminho.trim() !== '#') {
    try { source = safeUrl(new URL(flyer.caminho.trim(), new URL('../', import.meta.url)).href); } catch { /* Invalid PDF path. */ }
  }
  const pdfUrl = localUrl || source;
  const opener = document.activeElement;
  const previousOverflow = document.body.style.overflow;
  const dialog = document.createElement('dialog');
  dialog.className = 'viewer viewer-simple';
  dialog.setAttribute('aria-labelledby', 'viewer-title');
  dialog.innerHTML = `<header class="viewer-head"><div><h2 id="viewer-title">${escape(flyer.titulo)}</h2><small>${escape(flyer.exemplo ? ui.demo : `${ui.validade} ${formatDate(flyer.inicio)} ${ui.ate} ${formatDate(flyer.fim)}`)}</small></div><div class="viewer-tools"><button type="button" class="icon-btn" data-action="out" aria-label="${escape(ui.zoomOut)}">−</button><button type="button" class="viewer-zoom" data-action="reset" aria-label="${escape(ui.zoomReset || 'Repor zoom')}">100%</button><button type="button" class="icon-btn" data-action="in" aria-label="${escape(ui.zoomIn)}">+</button><button type="button" class="btn outline" data-action="full" aria-pressed="false">${escape(ui.full)}</button><a class="btn outline" href="${escape(pdfUrl)}" download="${escape(flyer.nomeFicheiro || 'marco-horizonte-folheto.pdf')}">${escape(ui.download)}</a><button type="button" class="icon-btn" data-action="close" aria-label="${escape(ui.fechar)}">${icon('close')}</button></div></header><div class="viewer-stage" aria-busy="true"><div class="book-scale"><div id="book"></div></div><p class="loading" role="status">${escape(ui.carregar)}</p></div><footer class="viewer-bottom"><div class="page-controls"><button type="button" class="icon-btn" data-action="prev" aria-label="${escape(ui.anterior)}" disabled>‹</button><span id="page-counter" aria-live="polite" aria-atomic="true"></span><button type="button" class="icon-btn" data-action="next" aria-label="${escape(ui.seguinte)}" disabled>›</button></div><span>${escape(ui.pdfAjuda)}</span><a class="text-link viewer-pdf-link" href="${escape(pdfUrl)}" target="_blank" rel="noopener noreferrer">${escape(ui.pdfAcessivel)}</a><span id="viewer-status" class="sr-only" role="status" aria-live="polite"></span></footer>`;
  document.body.append(dialog);
  try { dialog.showModal(); } catch (error) { dialog.remove(); if (localUrl) URL.revokeObjectURL(localUrl); throw error; }
  document.body.style.overflow = 'hidden';
  const stage = dialog.querySelector('.viewer-stage');
  const scale = dialog.querySelector('.book-scale');
  const book = dialog.querySelector('#book');
  const action = name => dialog.querySelector(`[data-action="${name}"]`);
    const renderTasks = new Set();
  const pageUrls = new Set();
  const pageRequests = new Map();
  const pageImages = new Map();
  let pdf, loadingTask, zoom = 1, cancelled = false, current = 0;
  let expanded = false, nativeOwned = false, nativePending = null, resizeFrame = 0, suppressCloseUntil = 0;
  let resizePages = () => {}, refreshPages = () => {};
  const nativeTarget = document.documentElement;
  const owner = document.querySelector('#app') || document.querySelector('#panel');
  const ownerContent = owner?.firstElementChild;
  const removalObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    if (!dialog.isConnected || (owner && !owner.isConnected) || (ownerContent && !ownerContent.isConnected)) clean();
  }) : null;
  if (document.documentElement) removalObserver?.observe(document.documentElement, { childList: true, subtree: true });

  function scheduleResize() {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; if (!cancelled) resizePages(); });
  }
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleResize) : null;
  resizeObserver?.observe(stage);
  window.addEventListener('resize', scheduleResize);
  window.visualViewport?.addEventListener('resize', scheduleResize);

  function setExpanded(value) {
    expanded = value;
    dialog.classList.toggle('is-fullscreen', value);
    const label = value ? ui.fullExit || 'Sair do ecrã inteiro' : ui.full;
    action('full').textContent = label;
    action('full').setAttribute('aria-label', label);
    action('full').setAttribute('aria-pressed', String(value));
    dialog.querySelector('#viewer-status').textContent = value ? 'Modo de ecrã inteiro ativo.' : 'Modo de ecrã inteiro desativado.';
    scheduleResize();
  }

  function exitNative() {
    if ((nativeOwned || nativePending) && document.fullscreenElement === nativeTarget && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function fullscreenChanged() {
    if (cancelled) return;
    if (nativePending && document.fullscreenElement === nativeTarget) nativeOwned = true;
    if (nativeOwned && document.fullscreenElement !== nativeTarget) {
      nativeOwned = false;
      suppressCloseUntil = performance.now() + 180;
      setExpanded(false);
    }
    scheduleResize();
  }
  document.addEventListener('fullscreenchange', fullscreenChanged);

  function clean() {
    if (cancelled) return;
    cancelled = true;
    if (viewerCleanup === clean) viewerCleanup = null;
    removalObserver?.disconnect();
    resizeObserver?.disconnect();
    cancelAnimationFrame(resizeFrame);
    window.removeEventListener('resize', scheduleResize);
    window.visualViewport?.removeEventListener('resize', scheduleResize);
    document.removeEventListener('fullscreenchange', fullscreenChanged);
    window.removeEventListener('pagehide', clean);
    exitNative();
    for (const task of renderTasks) { try { task.cancel(); } catch { /* Already finished. */ } }
    quietDestroy(pdf || loadingTask);
    for (const url of pageUrls) URL.revokeObjectURL(url);
    if (localUrl) URL.revokeObjectURL(localUrl);
    dialog.remove();
    document.body.style.overflow = previousOverflow;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  viewerCleanup = clean;
  window.addEventListener('pagehide', clean, { once: true });
  dialog.addEventListener('close', clean, { once: true });
  action('close').onclick = () => dialog.close();
  action('close').focus({ preventScroll: true });
  action('full').onclick = () => {
    setExpanded(!expanded);
    if (!expanded) { exitNative(); return; }
    // A dialog cannot request fullscreen. Expanding it always works; the document
    // is an eligible native target and leaves the modal in the top layer.
    if (nativePending || document.fullscreenElement || !document.fullscreenEnabled || !nativeTarget.requestFullscreen) return;
    try {
      const request = nativeTarget.requestFullscreen({ navigationUI: 'hide' });
      nativePending = request;
      request.then(() => {
        if (document.fullscreenElement === nativeTarget) {
          nativeOwned = true;
          if (cancelled || !expanded) exitNative();
        }
        if (nativePending === request) nativePending = null;
        if (!cancelled) scheduleResize();
      }).catch(() => {
        if (nativePending === request) nativePending = null;
        // CSS expansion remains active when native fullscreen is unavailable.
      });
    } catch { /* CSS expansion already provides the full available viewport. */ }
  };
  dialog.addEventListener('cancel', event => {
    if (expanded || performance.now() < suppressCloseUntil) {
      event.preventDefault();
      if (expanded) { setExpanded(false); exitNative(); }
    }
  });

  function changeZoom(delta, reset = false) {
    zoom = reset ? 1 : Math.min(2, Math.max(1, Number((zoom + delta).toFixed(2))));
    scale.style.zoom = zoom;
    stage.style.touchAction = zoom === 1 ? 'pan-y pinch-zoom' : 'auto';
    action('reset').textContent = `${Math.round(zoom * 100)}%`;
    action('out').disabled = zoom <= 1;
    action('in').disabled = zoom >= 2;
    refreshPages();
  }
  action('in').onclick = () => changeZoom(.25);
  action('out').onclick = () => changeZoom(-.25);
  action('reset').onclick = () => changeZoom(0, true);
  changeZoom(0);

  function navigate(next) {
    if (!pdf || action(next ? 'next' : 'prev').disabled) return;
    current = Math.max(0, Math.min(pdf.numPages - 1, current + (next ? 1 : -1)));
    stage.scrollTo?.(0, 0);
    refreshPages();
  }
  action('next').onclick = () => navigate(true);
  action('prev').onclick = () => navigate(false);
  let touchStart;
  stage.addEventListener('pointerdown', event => {
    touchStart = event.isPrimary && event.pointerType !== 'mouse' && zoom === 1 ? { x: event.clientX, y: event.clientY } : null;
  }, { passive: true });
  stage.addEventListener('pointerup', event => {
    if (!touchStart) return;
    const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) navigate(dx < 0);
  }, { passive: true });
  stage.addEventListener('pointercancel', () => { touchStart = null; }, { passive: true });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      setExpanded(false);
      exitNative();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    if (['ArrowRight', 'PageDown', 'ArrowLeft', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      navigate(['ArrowRight', 'PageDown'].includes(event.key));
    } else if (event.key === '+' || event.key === '=') { event.preventDefault(); changeZoom(.25); }
    else if (event.key === '-') { event.preventDefault(); changeZoom(-.25); }
    else if (event.key === '0') { event.preventDefault(); changeZoom(0, true); }
    else if (pdf && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      current = event.key === 'Home' ? 0 : pdf.numPages - 1;
      refreshPages();
    }
  });

  try {
    if (pdfUrl === '#') throw new Error('Missing PDF');
    const pdfjs = await pdfLibrary();
    if (cancelled) return;
    loadingTask = pdfjs.getDocument({ url: pdfUrl, isEvalSupported: false });
    loadingTask.onPassword = () => quietDestroy(loadingTask);
    pdf = await loadingTask.promise;
    if (cancelled) { quietDestroy(pdf); return; }
    const firstPage = await pdf.getPage(1);
    if (cancelled) return;
    const firstViewport = firstPage.getViewport({ scale: 1 });
    const ratio = firstViewport.height / firstViewport.width;
    const horizontal = ratio < 1;
    let pageWidth = 120, initialized = false;
    function fitPages() {
      const padding = getComputedStyle(stage);
      const availableWidth = Math.max(120, stage.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight));
      const availableHeight = Math.max(100, stage.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom));
      const spread = 1;
      pageWidth = Math.max(120, Math.floor(Math.min(availableWidth / spread, availableHeight / ratio, horizontal ? 1800 : 800)));
      const pageHeight = pageWidth * ratio;
      book.style.height = `${pageHeight}px`;
      scale.style.width = `${pageWidth * spread}px`;
      scale.style.maxWidth = 'none';
      book.style.minWidth = `${pageWidth}px`;
      book.style.minHeight = `${pageHeight}px`;
      book.style.maxWidth = `${pageWidth * spread}px`;
      if (initialized) {
        refreshPages();
      }
    }
    resizePages = fitPages;
    fitPages();

    const wrappers = Array.from({ length: pdf.numPages }, (_, index) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'pdf-page';
      wrapper.hidden = index !== current;
      wrapper.setAttribute('role', 'img');
      wrapper.setAttribute('aria-label', `${ui.pagina} ${index + 1}`);
      wrapper.setAttribute('aria-busy', 'true');
      wrapper.innerHTML = `<p class="loading">${escape(ui.carregar)} ${index + 1} / ${pdf.numPages}</p>`;
      book.append(wrapper);
      return wrapper;
    });

    function renderPage(number) {
      if (number < 1 || number > pdf.numPages || cancelled) return Promise.resolve();
      const targetWidth = Math.min(2200, Math.max(600, Math.ceil(pageWidth * zoom * Math.min(2, window.devicePixelRatio || 1))));
      const previous = pageRequests.get(number);
      if (previous) {
        if (previous.width >= targetWidth) return previous.promise;
        // Serialize work per page; a resize never lets an older raster overwrite
        // a newer one, and already sufficient snapshots remain cached.
        return previous.promise.then(() => {
          if (pageRequests.get(number) === previous) pageRequests.delete(number);
          return renderPage(number);
        });
      }
      const request = (async () => {
        const page = number === 1 ? firstPage : await pdf.getPage(number);
        if (cancelled) return;
        const initial = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: targetWidth / initial.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.setAttribute('aria-hidden', 'true');
        const task = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport });
        renderTasks.add(task);
        try { await task.promise; } finally { renderTasks.delete(task); }
        if (cancelled) return;
        // Cache a raster only for nearby pages; no page-turn engine or animation loop.
        const snapshot = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        canvas.width = canvas.height = 0;
        if (cancelled) return;
        if (!snapshot) throw new Error('PDF page image unavailable');
        const url = URL.createObjectURL(snapshot);
        pageUrls.add(url);
        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.setAttribute('aria-hidden', 'true');
        image.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain';
        try { await image.decode(); }
        catch (error) { URL.revokeObjectURL(url); pageUrls.delete(url); throw error; }
        if (cancelled) return;
        wrappers[number - 1].replaceChildren(image);
        wrappers[number - 1].setAttribute('aria-busy', 'false');
        const oldUrl = pageImages.get(number);
        pageImages.set(number, url);
        if (oldUrl) { URL.revokeObjectURL(oldUrl); pageUrls.delete(oldUrl); }
        page.cleanup();
      })();
      const record = { width: targetWidth, promise: request };
      pageRequests.set(number, record);
      request.catch(() => { if (pageRequests.get(number) === record) pageRequests.delete(number); });
      return request;
    }

    await renderPage(1);
    if (cancelled) return;
    dialog.querySelector('.viewer-stage > .loading')?.remove();
    stage.setAttribute('aria-busy', 'false');
    const update = () => {
      if (cancelled) return;
      const end = current + 1;
      wrappers.forEach((wrapper, index) => { wrapper.hidden = index !== current; });
      dialog.querySelector('#page-counter').textContent = `${ui.pagina} ${end} ${ui.de} ${pdf.numPages}`;
      action('prev').disabled = current === 0;
      action('next').disabled = end >= pdf.numPages;
      renderPage(end).then(() => {
        // Keep memory bounded when reading long PDFs.
        for (const [number, url] of pageImages) {
          if (Math.abs(number - (current + 1)) <= 1) continue;
          URL.revokeObjectURL(url); pageUrls.delete(url); pageImages.delete(number); pageRequests.delete(number);
          wrappers[number - 1].replaceChildren();
          wrappers[number - 1].setAttribute('aria-busy', 'true');
        }
      }).catch(() => {
        if (cancelled) return;
        if (!wrappers[end - 1].querySelector('img')) wrappers[end - 1].innerHTML = `<p class="viewer-error">${escape(ui.pdfErro)}</p>`;
        wrappers[end - 1].setAttribute('aria-busy', 'false');
        dialog.querySelector('#viewer-status').textContent = ui.pdfErro;
      });
    };
    initialized = true;
    refreshPages = update;
    fitPages();
    update();
  } catch {
    if (cancelled) return;
    quietDestroy(pdf || loadingTask);
    stage.setAttribute('aria-busy', 'false');
    stage.innerHTML = `<p class="viewer-error" role="alert">${escape(ui.pdfErro)}</p>`;
  }
}
