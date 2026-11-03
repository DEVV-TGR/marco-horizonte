import { esc as escape, safeUrl } from './utils.js?v=20261014-r2';

const galleryIcon = name => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${{
  all: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  previous: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  next: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="m9 5 10 7-10 7Z"/>'
}[name]}</svg>`;

function photoMarkup(photo, esc, sizes, loading = 'lazy') {
  return `<img src="${esc(safeUrl(photo.src))}" alt="${esc(photo.alt || photo.legenda || '')}"${photo.srcset ? ` srcset="${esc(photo.srcset)}" sizes="${sizes}"` : ''}${photo.width && photo.height ? ` width="${esc(photo.width)}" height="${esc(photo.height)}"` : ''} loading="${loading}" decoding="async">`;
}

function photoLabel(photo, index, count) {
  return `Abrir fotografia ${index + 1} de ${count}: ${photo.alt || photo.legenda || 'Marco Horizonte'}`;
}

export function galleryMarkup(data, esc = escape, options = {}) {
  if (!Array.isArray(data?.fotos) || !data.fotos.length) return '';
  const count = data.fotos.length;
  if (options.layout === 'showcase') {
    const preview = data.fotos.slice(0, 4);
    return `<div class="horizon-gallery gallery-showcase" role="region" aria-label="${esc(data.titulo)}">
      <div class="gallery-showcase-track" data-preview-count="${preview.length}" tabindex="0" aria-label="Pré-visualização das fotografias">${preview.map((photo, index) => `<button class="gallery-tile" type="button" data-photo-index="${index}" aria-label="${esc(photoLabel(photo, index, count))}">${photoMarkup(photo, esc, '(max-width: 720px) 65vw, (min-width: 1440px) 420px, 30vw')}</button>`).join('')}</div>
      <div class="gallery-showcase-footer"><button class="gallery-showcase-all" type="button" data-gallery-showcase="all">${galleryIcon('all')}<span>${esc(data.verTodas || 'Ver todas as fotos')}</span><span class="gallery-total" aria-label="${count} fotografias">${count}</span></button><button class="gallery-showcase-pause" type="button" data-gallery-showcase="pause" aria-label="Pausar movimento das fotografias" aria-pressed="false" hidden>${galleryIcon('pause')}</button></div>
    </div>`;
  }
  if (options.layout === 'strip') {
    return `<div class="horizon-gallery gallery-strip" role="region" aria-label="${esc(data.titulo)}" tabindex="0">
      <div class="gallery-stage">${data.fotos.map(photo => `<figure class="horizon-slide"><div class="photo-window"><img src="${esc(safeUrl(photo.src))}" alt="${esc(photo.alt)}"${photo.srcset ? ` srcset="${esc(photo.srcset)}" sizes="(max-width: 720px) 77vw, (min-width: 1440px) 420px, 27vw"` : ''}${photo.width && photo.height ? ` width="${esc(photo.width)}" height="${esc(photo.height)}"` : ''} loading="lazy" decoding="async" class="${photo.recorte ? 'crop-instagram' : ''}"></div><figcaption>${esc(photo.legenda)}</figcaption></figure>`).join('')}</div>
      <div class="gallery-strip-nav"><button type="button" data-gallery="previous" aria-label="${esc(data.anterior)}" disabled><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5m6-6-6 6 6 6"/></svg></button><button type="button" data-gallery="next" aria-label="${esc(data.seguinte)}"${count < 2 ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button></div>
    </div>`;
  }
  return `<div class="horizon-gallery" role="region" aria-roledescription="${esc(data.tipo)}" aria-label="${esc(data.titulo)}" tabindex="0">
    <div class="gallery-stage">${data.fotos.map((photo, index) => `<figure class="horizon-slide ${index === 0 ? 'is-active' : ''}" role="group" aria-label="${index + 1} / ${count}" aria-hidden="${index !== 0}"><div class="photo-window"><img src="${esc(safeUrl(photo.src))}" alt="${esc(photo.alt)}"${photo.srcset?` srcset="${esc(photo.srcset)}" sizes="${esc(photo.sizes||'100vw')}"`:""}${photo.width&&photo.height?` width="${esc(photo.width)}" height="${esc(photo.height)}"`:""} loading="lazy" decoding="async" class="${photo.recorte ? 'crop-instagram' : ''}"></div><figcaption>${esc(photo.legenda)}</figcaption></figure>`).join('')}</div>
    <div class="gallery-controls"><div class="gallery-arrows"><button type="button" data-gallery="previous" aria-label="${esc(data.anterior)}"${count < 2 ? ' disabled' : ''}>←</button><button type="button" data-gallery="next" aria-label="${esc(data.seguinte)}"${count < 2 ? ' disabled' : ''}>→</button></div><span class="gallery-count" aria-live="off"></span><div class="gallery-dots" role="group" aria-label="${esc(data.titulo)}">${data.fotos.map((photo, index) => `<button type="button" data-gallery-index="${index}" aria-label="${esc(`${index + 1} / ${count}: ${photo.alt || photo.legenda || data.titulo}`)}"${index === 0 ? ' aria-current="true"' : ''}><span></span></button>`).join('')}</div><button class="gallery-pause" type="button" data-gallery="pause"${count < 2 ? ' hidden' : ''}></button></div><div class="gallery-progress" aria-hidden="true"><span></span></div><span class="sr-only gallery-announcement" aria-live="polite" aria-atomic="true"></span></div>`;
}

const instances = new WeakMap();
let activeCleanup;
let gallerySequence = 0;

export function cleanupGallery() {
  activeCleanup?.();
  activeCleanup = null;
}

function watchRemoval(element, cleanup) {
  const owner = element.closest('#app') || document.documentElement;
  const observer = owner && typeof MutationObserver === 'function' ? new MutationObserver(() => { if (!element.isConnected) cleanup(); }) : null;
  observer?.observe(owner, { childList: true, subtree: true });
  return observer;
}

// A few dominant, separated colours give each photograph its own subdued backdrop.
export function galleryPalette(pixels) {
  const colours = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const light = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
    if (pixels[i + 3] < 200 || light < 18 || light > 244) continue;
    const key = rgb.map(value => Math.round(value / 32) * 32).join(',');
    const colour = colours.get(key) || { rgb, score: 0 };
    colour.score += 1 + (Math.max(...rgb) - Math.min(...rgb)) / 128;
    colours.set(key, colour);
  }
  const ranked = [...colours.values()].sort((a, b) => b.score - a.score);
  const colourful = ranked.filter(colour => Math.max(...colour.rgb) - Math.min(...colour.rgb) >= 35);
  const candidates = colourful.length ? colourful : ranked;
  const selected = [];
  for (const colour of candidates) {
    if (selected.every(rgb => Math.hypot(...rgb.map((value, i) => value - colour.rgb[i])) > 65)) selected.push(colour.rgb);
    if (selected.length === 3) break;
  }
  if (!selected.length) return ['49 57 64', '62 52 43', '29 36 46'];
  while (selected.length < 3) selected.push(selected[0].map((value, i) => Math.min(255, value + (i === selected.length - 1 ? 36 : 0))));
  return selected.map(rgb => rgb.map(value => Math.round(12 + value * .34)).join(' '));
}

function initShowcase(element, data) {
  const photos = data?.fotos;
  const track = element.querySelector('.gallery-showcase-track');
  if (!track || !Array.isArray(photos) || !photos.length) return () => {};
  const tiles = [...track.querySelectorAll('.gallery-tile')];
  const pause = element.querySelector('[data-gallery-showcase="pause"]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 720px)');
  const events = new AbortController();
  const options = { signal: events.signal };
  const palettes = new Map();
  let timer, dialog, dialogEvents, dialogResizeObserver, opener, gridOpener, previousOverflow, photoIndex = 0;
  let paused = false, focused = false, dialogOpen = false, destroyed = false;
  let visible = !('IntersectionObserver' in globalThis);
  const maxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);
  const tileLeft = tile => tile.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;

  function schedule() {
    clearTimeout(timer);
    if (!element.isConnected) { cleanup(); return; }
    if (destroyed || paused || focused || dialogOpen || !visible || document.hidden || motion.matches || !mobile.matches || maxScroll() < 2) return;
    timer = setTimeout(() => {
      const next = tiles.find(tile => tileLeft(tile) > track.scrollLeft + 4);
      track.scrollTo({ left: track.scrollLeft >= maxScroll() - 4 ? 0 : Math.min(maxScroll(), next ? tileLeft(next) : maxScroll()), behavior: 'smooth' });
      schedule();
    }, Math.max(4500, Number(data.intervalo) || 6000));
  }
  function updatePause() {
    pause.hidden = !mobile.matches || motion.matches || maxScroll() < 2;
    pause.setAttribute('aria-pressed', String(paused));
    pause.setAttribute('aria-label', paused ? 'Retomar movimento das fotografias' : 'Pausar movimento das fotografias');
    pause.innerHTML = galleryIcon(paused ? 'play' : 'pause');
  }
  function pauseMovement() { paused = true; updatePause(); schedule(); }
  function resize() { updatePause(); schedule(); fitPhoto(); }
  function fitPhoto() {
    if (!dialog || dialog.dataset.view !== 'photo') return;
    const figure = dialog.querySelector('.gallery-zoom-figure');
    const caption = dialog.querySelector('.gallery-photo-caption');
    if (!figure.clientHeight) return;
    const margin = parseFloat(getComputedStyle(caption).marginTop) || 0;
    dialog.style.setProperty('--gallery-image-max-height', `${Math.max(40, figure.clientHeight - caption.offsetHeight - margin)}px`);
  }
  function applyPalette(img) {
    if (!dialog || !dialog.contains(img) || !img.naturalWidth) return;
    const source = img.currentSrc || img.src;
    let palette = palettes.get(source);
    if (!palette) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(img, 0, 0, 32, 32);
        palette = galleryPalette(context.getImageData(0, 0, 32, 32).data);
      } catch { palette = galleryPalette([]); }
      palettes.set(source, palette);
    }
    palette.forEach((colour, index) => dialog.style.setProperty(`--gallery-tone-${['a', 'b', 'c'][index]}`, colour));
  }
  function showPhoto(index, focus = false) {
    photoIndex = (index % photos.length + photos.length) % photos.length;
    const photo = photos[photoIndex];
    dialog.dataset.view = 'photo';
    dialog.querySelector('.gallery-all-grid').hidden = true;
    dialog.querySelector('.gallery-photo-view').hidden = false;
    dialog.querySelector('[data-gallery-dialog="all"]').hidden = false;
    dialog.querySelector('.gallery-dialog-count').textContent = `${photoIndex + 1} / ${photos.length}`;
    dialog.querySelector('.gallery-photo-caption').textContent = photo.legenda || photo.alt || '';
    const img = dialog.querySelector('.gallery-large-photo');
    img.alt = photo.alt || photo.legenda || '';
    if (photo.srcset) { img.srcset = photo.srcset; img.sizes = '(min-width: 1100px) 1000px, 92vw'; }
    else { img.removeAttribute('srcset'); img.removeAttribute('sizes'); }
    if (photo.width && photo.height) { img.width = photo.width; img.height = photo.height; }
    else { img.removeAttribute('width'); img.removeAttribute('height'); }
    galleryPalette([]).forEach((colour, position) => dialog.style.setProperty(`--gallery-tone-${['a', 'b', 'c'][position]}`, colour));
    img.src = safeUrl(photo.src);
    if (img.complete && img.naturalWidth) applyPalette(img);
    fitPhoto();
    if (focus) dialog.querySelector('[data-gallery-dialog="close"]').focus({ preventScroll: true });
  }
  function showAll(focus = false) {
    dialog.dataset.view = 'all';
    dialog.querySelector('.gallery-all-grid').hidden = false;
    dialog.querySelector('.gallery-photo-view').hidden = true;
    dialog.querySelector('[data-gallery-dialog="all"]').hidden = true;
    dialog.querySelector('.gallery-dialog-count').textContent = `${photos.length} ${photos.length === 1 ? 'fotografia' : 'fotografias'}`;
    if (focus) {
      const target = dialog.querySelector(`[data-gallery-photo="${photoIndex}"]`) || gridOpener;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    }
  }
  function open(view, index, button) {
    if (dialogOpen) return;
    opener = button;
    gridOpener = null;
    dialogOpen = true;
    schedule();
    previousOverflow = document.body.style.overflow;
    const titleId = `gallery-title-${++gallerySequence}`;
    dialog = document.createElement('dialog');
    dialog.className = 'gallery-dialog';
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<div class="gallery-dialog-shell"><header class="gallery-dialog-header"><div><h2 id="${titleId}">${escape(data.titulo || 'A nossa galeria')}</h2><span class="gallery-dialog-count" aria-live="polite"></span></div><div class="gallery-dialog-tools"><button class="gallery-dialog-all" type="button" data-gallery-dialog="all" aria-label="Ver todas as fotos">${galleryIcon('all')}<span>Todas as fotos</span></button><button class="gallery-dialog-close" type="button" data-gallery-dialog="close" aria-label="${escape(data.fechar || 'Fechar galeria')}" autofocus>${galleryIcon('close')}</button></div></header><div class="gallery-all-grid">${photos.map((photo, position) => `<button class="gallery-grid-photo" type="button" data-gallery-photo="${position}" aria-label="${escape(photoLabel(photo, position, photos.length))}">${photoMarkup(photo, escape, '(max-width: 720px) 44vw, 30vw')}</button>`).join('')}</div><div class="gallery-photo-view" hidden><div class="gallery-photo-layout"><button class="gallery-dialog-arrow gallery-dialog-previous" type="button" data-gallery-dialog="previous" aria-label="${escape(data.anterior || 'Fotografia anterior')}"${photos.length < 2 ? ' hidden' : ''}>${galleryIcon('previous')}</button><figure class="gallery-zoom-figure"><div class="gallery-large-stage"><img class="gallery-large-photo" alt="" decoding="async"></div><figcaption class="gallery-photo-caption" aria-live="polite"></figcaption></figure><button class="gallery-dialog-arrow gallery-dialog-next" type="button" data-gallery-dialog="next" aria-label="${escape(data.seguinte || 'Fotografia seguinte')}"${photos.length < 2 ? ' hidden' : ''}>${galleryIcon('next')}</button></div></div></div>`;
    document.body.append(dialog);
    const thisDialog = dialog;
    dialogEvents = new AbortController();
    const dialogOptions = { signal: dialogEvents.signal };
    thisDialog.querySelector('.gallery-large-photo').addEventListener('load', event => { applyPalette(event.target); fitPhoto(); }, dialogOptions);
    dialogResizeObserver = 'ResizeObserver' in globalThis ? new ResizeObserver(fitPhoto) : null;
    dialogResizeObserver?.observe(thisDialog.querySelector('.gallery-zoom-figure'));
    dialogResizeObserver?.observe(thisDialog.querySelector('.gallery-photo-caption'));
    thisDialog.addEventListener('click', event => {
      const thumbnail = event.target.closest('[data-gallery-photo]');
      if (thumbnail) { gridOpener = thumbnail; showPhoto(Number(thumbnail.dataset.galleryPhoto), true); return; }
      const action = event.target.closest('[data-gallery-dialog]')?.dataset.galleryDialog;
      if (action === 'close') thisDialog.close();
      else if (action === 'all') showAll(true);
      else if (action === 'previous') showPhoto(photoIndex - 1);
      else if (action === 'next') showPhoto(photoIndex + 1);
      else if (event.target === thisDialog) {
        const box = thisDialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) thisDialog.close();
      }
    }, dialogOptions);
    thisDialog.addEventListener('keydown', event => {
      if (thisDialog.dataset.view !== 'photo') return;
      const target = { ArrowLeft: photoIndex - 1, ArrowRight: photoIndex + 1, Home: 0, End: photos.length - 1 }[event.key];
      if (target !== undefined) { event.preventDefault(); showPhoto(target); }
    }, dialogOptions);
    let touchStart;
    const stage = thisDialog.querySelector('.gallery-large-stage');
    stage.addEventListener('touchstart', event => {
      touchStart = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { ...dialogOptions, passive: true });
    stage.addEventListener('touchend', event => {
      if (touchStart && event.changedTouches.length) {
        const dx = event.changedTouches[0].clientX - touchStart.x;
        const dy = event.changedTouches[0].clientY - touchStart.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) showPhoto(photoIndex + (dx < 0 ? 1 : -1));
      }
      touchStart = null;
    }, { ...dialogOptions, passive: true });
    stage.addEventListener('touchcancel', () => { touchStart = null; }, dialogOptions);
    thisDialog.addEventListener('close', () => {
      if (dialog !== thisDialog) return;
      dialogEvents.abort();
      thisDialog.remove();
      dialogResizeObserver?.disconnect();
      dialogResizeObserver = null;
      dialog = null;
      dialogOpen = false;
      document.body.style.overflow = previousOverflow;
      if (!destroyed && opener?.isConnected) opener.focus({ preventScroll: true });
      schedule();
    }, { once: true, ...dialogOptions });
    if (view === 'all') showAll();
    else showPhoto(index);
    try { thisDialog.showModal(); } catch {
      dialogEvents.abort();thisDialog.remove();dialogResizeObserver?.disconnect();dialog=null;dialogOpen=false;schedule();return;
    }
    document.body.style.overflow = 'hidden';
    fitPhoto();
  }
  element.addEventListener('click', event => {
    const tile = event.target.closest('[data-photo-index]');
    if (tile) { open('photo', Number(tile.dataset.photoIndex), tile); return; }
    const button = event.target.closest('[data-gallery-showcase]');
    if (button?.dataset.galleryShowcase === 'all') open('all', 0, button);
    else if (button?.dataset.galleryShowcase === 'pause') { paused = !paused; updatePause(); schedule(); }
  }, options);
  track.addEventListener('pointerdown', pauseMovement, { ...options, passive: true });
  track.addEventListener('wheel', event => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) pauseMovement(); }, { ...options, passive: true });
  track.addEventListener('keydown', event => {
    if (maxScroll() < 2) return;
    const distance = tiles.length > 1 ? tileLeft(tiles[1]) - tileLeft(tiles[0]) : track.clientWidth;
    const left = { ArrowLeft: track.scrollLeft - distance, ArrowRight: track.scrollLeft + distance, Home: 0, End: maxScroll() }[event.key];
    if (left !== undefined) { event.preventDefault(); pauseMovement(); track.scrollTo({ left: Math.max(0, Math.min(maxScroll(), left)), behavior: motion.matches ? 'auto' : 'smooth' }); }
  }, options);
  element.addEventListener('focusin', event => { focused = track.contains(event.target); schedule(); }, options);
  element.addEventListener('focusout', event => { focused = track.contains(event.relatedTarget); schedule(); }, options);
  document.addEventListener('visibilitychange', schedule, options);
  motion.addEventListener('change', resize, options);
  mobile.addEventListener('change', resize, options);
  const intersection = 'IntersectionObserver' in globalThis ? new IntersectionObserver(entries => { visible = entries[0].isIntersecting; schedule(); }, { threshold: .3 }) : null;
  intersection?.observe(element);
  const resizeObserver = 'ResizeObserver' in globalThis ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(track);
  const owner = element.closest('#app');
  const ownerObserver = owner && 'MutationObserver' in globalThis ? new MutationObserver(() => { if (!element.isConnected) cleanup(); }) : null;
  ownerObserver?.observe(owner, { childList: true, subtree: true });
  window.addEventListener('resize', resize, options);
  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(timer);
    events.abort();
    intersection?.disconnect();
    resizeObserver?.disconnect();
    ownerObserver?.disconnect();
    dialogResizeObserver?.disconnect();
    dialogEvents?.abort();
    if (dialog) {
      dialog.remove();
      dialog = null;
      document.body.style.overflow = previousOverflow;
    }
  }
  instances.set(element, cleanup);
  activeCleanup = cleanup;
  resize();
  return cleanup;
}

function initStrip(element) {
  const stage = element.querySelector('.gallery-stage');
  const slides = [...element.querySelectorAll('.horizon-slide')];
  if (!stage || !slides.length) return;
  const previous = element.querySelector('[data-gallery="previous"]');
  const next = element.querySelector('[data-gallery="next"]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const options = { signal: events.signal };
  const maxScroll = () => Math.max(0, stage.scrollWidth - stage.clientWidth);
  const distance = () => slides.length > 1
    ? Math.abs(slides[1].getBoundingClientRect().left - slides[0].getBoundingClientRect().left)
    : stage.clientWidth;

  function updateButtons() {
    previous.disabled = stage.scrollLeft <= 2;
    next.disabled = stage.scrollLeft >= maxScroll() - 2;
  }
  function scrollTo(left) {
    stage.scrollTo({
      left: Math.max(0, Math.min(maxScroll(), left)),
      behavior: reducedMotion.matches ? 'auto' : 'smooth'
    });
  }
  element.addEventListener('click', event => {
    const button = event.target.closest('[data-gallery]');
    if (!button || !element.contains(button) || button.disabled) return;
    if (button.dataset.gallery === 'previous') scrollTo(stage.scrollLeft - distance());
    else if (button.dataset.gallery === 'next') scrollTo(stage.scrollLeft + distance());
  }, options);
  element.addEventListener('keydown', event => {
    if (maxScroll() <= 2) return;
    const left = {
      ArrowLeft: stage.scrollLeft - distance(),
      ArrowRight: stage.scrollLeft + distance(),
      Home: 0,
      End: maxScroll()
    }[event.key];
    if (left !== undefined) {
      event.preventDefault();
      scrollTo(left);
    }
  }, options);
  stage.addEventListener('scroll', updateButtons, { ...options, passive: true });
  const observer = 'ResizeObserver' in globalThis ? new ResizeObserver(updateButtons) : null;
  observer?.observe(stage);
  slides.forEach(slide => observer?.observe(slide));
  window.addEventListener('resize', updateButtons, options);
  let removed;
  const cleanup = () => { events.abort(); observer?.disconnect(); removed?.disconnect(); };
  removed = watchRemoval(element, cleanup);
  instances.set(element, cleanup);
  activeCleanup = cleanup;
  updateButtons();
  return cleanup;
}

export function initGallery(data) {
  cleanupGallery();
  const element = document.querySelector('.horizon-gallery');
  if (!element) return () => {};
  instances.get(element)?.();
  if (element.classList.contains('gallery-showcase')) {
    return initShowcase(element, data);
  }
  if (element.classList.contains('gallery-strip')) {
    return initStrip(element);
  }
  const slides = [...element.querySelectorAll('.horizon-slide')];
  if (!slides.length) return () => {};
  const pause = element.querySelector('[data-gallery="pause"]');
  const progress = element.querySelector('.gallery-progress span');
  const counter = element.querySelector('.gallery-count');
  const announcement = element.querySelector('.gallery-announcement');
  const dots = [...element.querySelectorAll('[data-gallery-index]')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const options = { signal: events.signal };
  let index = 0, timer, frame, destroyed = false, paused = reducedMotion.matches, hovered = false, focused = false;
  let visible = !('IntersectionObserver' in globalThis), touchStart = null;
  const delay = Math.max(4000, Number(data.intervalo) || 6000);

  function schedule() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    progress.style.animation = 'none';
    if (!element.isConnected) { cleanup(); return; }
    if (destroyed) return;
    if (slides.length < 2 || paused || hovered || focused || !visible || document.hidden || reducedMotion.matches) return;
    frame = requestAnimationFrame(() => { progress.style.animation = `galleryTimer ${delay}ms linear forwards`; });
    timer = setTimeout(() => { show(index + 1); schedule(); }, delay);
  }
  function label() {
    pause.hidden = slides.length < 2 || reducedMotion.matches;
    pause.textContent = paused ? data.retomar : data.pausar;
    pause.setAttribute('aria-pressed', String(paused));
  }
  function show(next, manual = false) {
    index = ((next % slides.length) + slides.length) % slides.length;
    slides.forEach((slide, position) => {
      slide.classList.toggle('is-active', position === index);
      slide.setAttribute('aria-hidden', String(position !== index));
    });
    dots.forEach((dot, position) => {
      if (position === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    counter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`;
    if (manual) {
      announcement.textContent = `${index + 1} / ${slides.length}. ${slides[index].querySelector('img').alt}`;
      schedule();
    }
  }

  element.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !element.contains(button)) return;
    if (button.hasAttribute('data-gallery-index')) show(Number(button.dataset.galleryIndex), true);
    else if (button.dataset.gallery === 'previous') show(index - 1, true);
    else if (button.dataset.gallery === 'next') show(index + 1, true);
    else if (button.dataset.gallery === 'pause') { paused = !paused; label(); schedule(); }
  }, options);
  element.addEventListener('keydown', event => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: slides.length - 1 }[event.key];
    if (next !== undefined) { event.preventDefault(); show(next, true); }
  }, options);
  element.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') { hovered = true; schedule(); } }, options);
  element.addEventListener('pointerleave', () => { hovered = false; schedule(); }, options);
  element.addEventListener('focusin', () => { focused = true; schedule(); }, options);
  element.addEventListener('focusout', event => { focused = element.contains(event.relatedTarget); schedule(); }, options);
  element.addEventListener('touchstart', event => {
    if (event.touches.length === 1) touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    else touchStart = null;
  }, { ...options, passive: true });
  element.addEventListener('touchend', event => {
    if (touchStart && event.changedTouches.length) {
      const dx = event.changedTouches[0].clientX - touchStart.x;
      const dy = event.changedTouches[0].clientY - touchStart.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) show(index + (dx < 0 ? 1 : -1), true);
    }
    touchStart = null;
  }, { ...options, passive: true });
  element.addEventListener('touchcancel', () => { touchStart = null; }, options);
  const observer = 'IntersectionObserver' in globalThis ? new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    schedule();
  }, { threshold: .25 }) : null;
  observer?.observe(element);
  document.addEventListener('visibilitychange', schedule, options);
  reducedMotion.addEventListener('change', () => { paused = reducedMotion.matches; label(); schedule(); }, options);
  let removed;
  function cleanup() { if (destroyed) return; destroyed = true; events.abort(); observer?.disconnect(); removed?.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame); }
  removed = watchRemoval(element, cleanup);
  instances.set(element, cleanup);
  activeCleanup = cleanup;
  show(0); label(); schedule();
  return cleanup;
}
