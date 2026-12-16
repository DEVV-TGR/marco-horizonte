// Motion is tied to the page content. Pending elements remain fully visible;
// maps, forms and dialogs keep their own coordinate space.
const instances = new WeakMap();
const entrySelectors = [
  'main .eyebrow', 'main h1', 'main h2',
  '.hero-copy > p', '.hero-actions', '.hero-proof', '.about-copy > p',
  '.listing-top > p', '.section-head p', '.contact-copy > p',
  '.about-values > span', '.flyer-features > span',
  '.value-card', '.chapter-heading > p', '.flyer-copy > p', '.flyer-story > p',
  '.chapter-label', '.photo-window', '.flyer-display',
  '.store-card', '.home-store-label', '.gallery-stat',
  '.detail-address', '.detail-next > span'
].join(',');
const excluded = '.map, .leaflet-container, .viewer, dialog, form, .address-combobox, [aria-hidden="true"]';
const motionClasses = ['motion-item', 'motion-heading', 'motion-eyebrow', 'motion-photo', 'motion-chapter', 'motion-seen', 'motion-arriving'];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function initMotion(root) {
  instances.get(root)?.destroy();
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 720px)');
  const events = new AbortController();
  const header = root.querySelector('.header');
  const progress = root.querySelector('.reading-progress');
  const back = root.querySelector('.back-top');
  const targets = new Set(), pending = new Set(), animations = new Map();
  const visuals = new Map(), activeVisuals = new Set();
  let frame = 0, layoutDirty = true, stopped = false, range = 0;
  let renderedProgress = null, viewport = innerHeight;
  const listens = { signal: events.signal };

  function visibleNow(element) {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < viewport;
  }
  function finish(element) {
    pending.delete(element);
    entryObserver?.unobserve(element);
    for (const animation of animations.get(element) || []) animation.cancel();
    animations.delete(element);
    element.classList.remove('motion-arriving');
    element.style.removeProperty('--motion-entry-delay');
    element.classList.add('motion-seen');
  }
  function entranceDelay(element) {
    const hero = element.closest('.hero-copy');
    if (hero) {
      const order = [...hero.querySelectorAll('.eyebrow, h1, :scope > p, .hero-actions, .hero-proof')].indexOf(element);
      return Math.max(0, order) * 75;
    }
    const photo = element.matches('.photo-window');
    const tile = element.matches('.store-card');
    const group = element.closest(photo ? '.gallery-stage' : '.store-grid, .explorer-results, .home-store-list, .about-values, .flyer-features');
    if (!group) return 0;
    const selector = photo ? '.photo-window' : tile ? '.store-card' : '.value-card, .about-values > span, .flyer-features > span';
    const order = Math.max(0, [...group.querySelectorAll(selector)].indexOf(element));
    return Math.min(order % (tile ? 3 : 5), 4) * (photo ? 90 : tile ? 55 : 85);
  }
  function enter(element) {
    if (!pending.has(element)) return;
    pending.delete(element);
    entryObserver?.unobserve(element);
    element.classList.add('motion-seen');
    if (media.matches || !element.animate || document.hidden) return;
    const heading = element.matches('h1, h2');
    const photo = element.matches('.photo-window');
    const tile = element.matches('.store-card');
    const chapter = element.matches('.chapter-label');
    const duration = photo ? 950 : heading ? 840 : chapter ? 900 : tile ? 620 : 760;
    const delay = entranceDelay(element);
    element.style.setProperty('--motion-entry-delay', `${delay}ms`);
    element.classList.add('motion-arriving');
    const options = { duration, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' };
    const handles = new Set();
    const keyframes = photo ? [
      { opacity: .8, translate: '0 18px', clipPath: 'inset(6% 0 6% 0 round 12px)' },
      { opacity: 1, translate: '0 0', clipPath: 'inset(0% 0 0% 0 round 12px)' }
    ] : [
      { opacity: heading ? .65 : tile ? .9 : .76, translate: `0 ${heading ? 22 : tile ? 12 : chapter ? 10 : 18}px` },
      { opacity: 1, translate: '0 0' }
    ];
    handles.add(element.animate(keyframes, options));
    const image = photo ? element.querySelector('img') : null;
    if (image?.animate) handles.add(image.animate([{ scale: 1.06 }, { scale: 1 }], options));
    animations.set(element, handles);
    Promise.allSettled([...handles].map(animation => animation.finished)).then(() => {
      if (animations.get(element) !== handles) return;
      animations.delete(element);
      element.classList.remove('motion-arriving');
      element.style.removeProperty('--motion-entry-delay');
    });
  }
  const entryObserver = 'IntersectionObserver' in globalThis ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) enter(entry.target);
  }, { threshold: .08, rootMargin: '0px 0px -18px 0px' }) : null;
  const visualObserver = 'IntersectionObserver' in globalThis ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      const item = visuals.get(entry.target);
      if (!item) continue;
      const active = entry.isIntersecting && !media.matches;
      if (active) activeVisuals.add(item);
      else activeVisuals.delete(item);
      item.element.classList.toggle('is-motion-active', active);
    }
    schedule();
  }, { rootMargin: '100px 0px' }) : null;

  function resetVisual(item) {
    activeVisuals.delete(item);
    item.element.style.removeProperty('--motion-y');
    item.element.style.removeProperty('--motion-flyer-y');
    item.element.style.removeProperty('--motion-flyer-tilt');
    item.element.removeAttribute('data-motion-parallax');
    item.element.removeAttribute('data-motion-flyer');
    item.element.classList.remove('is-motion-active');
  }
  function addVisual(element, container, type) {
    if (visuals.has(container)) return;
    const item = { element, container, type, top: 0, height: 0 };
    visuals.set(container, item);
    element.setAttribute(type === 'flyer' ? 'data-motion-flyer' : 'data-motion-parallax', '');
    visualObserver.observe(container);
  }
  function refresh() {
    if (stopped) return;
    viewport = innerHeight;
    for (const target of targets) if (!target.isConnected) {
      finish(target); target.classList.remove(...motionClasses); targets.delete(target);
    }
    for (const element of root.querySelectorAll(entrySelectors)) {
      if (targets.has(element) || element.closest(excluded)) continue;
      // Cards enter as a unit; headings or actions inside them do not enter twice.
      if (!element.matches('.store-card') && element.closest('.store-card')) continue;
      if (!element.getClientRects().length) continue; // Reconsider hidden results on refresh.
      targets.add(element);
      element.classList.add('motion-item');
      if (element.matches('h1, h2')) element.classList.add('motion-heading');
      if (element.matches('.eyebrow:not(.pill)')) element.classList.add('motion-eyebrow');
      if (element.matches('.photo-window')) element.classList.add('motion-photo');
      if (element.matches('.chapter-label')) element.classList.add('motion-chapter');
      if (media.matches) finish(element);
      else {
        pending.add(element);
        if (visibleNow(element)) enter(element);
        else if (entryObserver) entryObserver.observe(element);
        else finish(element); // Without an observer the rest of the page stays visible.
      }
    }
    for (const [container, item] of visuals) if (
      !container.isConnected || !item.element.isConnected || (mobile.matches && container.matches('.hero-backdrop'))
    ) {
      visualObserver?.unobserve(container); resetVisual(item); visuals.delete(container);
    }
    if (visualObserver && !media.matches) {
      const imageSelector = '.page-banner-image > img, .contact-visual > img';
      for (const image of root.querySelectorAll(mobile.matches ? imageSelector : `.hero-backdrop > img, ${imageSelector}`)) {
        addVisual(image, image.parentElement, 'image');
      }
      for (const display of root.querySelectorAll('.flyer-display')) {
        const cover = display.querySelector('.flyer-cover-frame');
        if (cover) addVisual(cover, display, 'flyer');
      }
    }
    layoutDirty = true;
    schedule();
  }

  function render() {
    frame = 0;
    if (stopped || document.hidden) return;
    const y = Math.max(0, scrollY);
    // Batch geometry reads before writing transforms or header state.
    if (layoutDirty) {
      viewport = innerHeight;
      range = Math.max(0, document.documentElement.scrollHeight - viewport);
      for (const item of visuals.values()) {
        const rect = item.container.getBoundingClientRect();
        item.top = rect.top + y; item.height = rect.height;
      }
      layoutDirty = false;
    }
    const nextProgress = range ? clamp(y / range, 0, 1) : 0;
    if (renderedProgress === null || media.matches) renderedProgress = nextProgress;
    else renderedProgress += (nextProgress - renderedProgress) * .24;
    if (Math.abs(nextProgress - renderedProgress) < .0003) renderedProgress = nextProgress;
    if (progress) progress.style.transform = `scaleX(${renderedProgress})`;
    header?.classList.toggle('is-scrolled', y > 30);
    back?.classList.toggle('show', y > 650);
    if (!media.matches) for (const item of activeVisuals) {
      const centre = clamp((item.top + item.height / 2 - y - viewport / 2) / ((viewport + item.height) / 2), -1, 1);
      if (item.type === 'flyer') {
        item.element.style.setProperty('--motion-flyer-y', `${(-centre * 10).toFixed(2)}px`);
        item.element.style.setProperty('--motion-flyer-tilt', `${(centre * 2).toFixed(2)}deg`);
      } else {
        const amplitude = Math.min(innerWidth < 720 ? 12 : 24, item.height * .04);
        item.element.style.setProperty('--motion-y', `${(-centre * amplitude).toFixed(2)}px`);
      }
    }
    // Only the short progress interpolation needs subsequent frames.
    if (!media.matches && renderedProgress !== nextProgress) schedule();
  }
  function schedule() {
    if (!frame && !stopped && !document.hidden) frame = requestAnimationFrame(render);
  }
  function resize() { layoutDirty = true; schedule(); }
  function preferences() {
    root.classList.toggle('motion-enabled', !media.matches);
    if (media.matches) {
      for (const element of targets) finish(element);
      visualObserver?.disconnect();
      for (const item of visuals.values()) resetVisual(item);
      visuals.clear(); activeVisuals.clear();
      cancelAnimationFrame(frame); frame = 0;
    }
    refresh();
  }
  const resizeObserver = 'ResizeObserver' in globalThis ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(root);
  addEventListener('scroll', schedule, { ...listens, passive: true });
  addEventListener('resize', resize, { ...listens, passive: true });
  globalThis.visualViewport?.addEventListener('resize', resize, { ...listens, passive: true });
  root.addEventListener('load', resize, { ...listens, capture: true });
  root.addEventListener('focusin', event => {
    for (const element of targets) if (element === event.target || element.contains(event.target)) finish(element);
  }, listens);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame); frame = 0;
      for (const element of animations.keys()) finish(element);
    } else { layoutDirty = true; schedule(); }
  }, listens);
  media.addEventListener('change', preferences, listens);
  mobile.addEventListener('change', refresh, listens);
  back?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: media.matches ? 'instant' : 'smooth' }), listens);
  // Revisão final (M5): no telemóvel o botão fixo tapava um cartão da grelha das lojas. Enquanto a grelha está no
  // ecrã, o botão ganha `over-stores` e o CSS de telemóvel (home.css) esconde-o.
  const storeGrid = back && root.querySelector('.explorer-results');
  const storeGridObserver = storeGrid && 'IntersectionObserver' in globalThis
    ? new IntersectionObserver(entries => { for (const entry of entries) back.classList.toggle('over-stores', entry.isIntersecting); })
    : null;
  storeGridObserver?.observe(storeGrid);

  const instance = {
    refresh,
    destroy() {
      if (stopped) return;
      stopped = true; events.abort(); cancelAnimationFrame(frame);
      entryObserver?.disconnect(); visualObserver?.disconnect(); resizeObserver?.disconnect(); storeGridObserver?.disconnect();
      back?.classList.remove('over-stores');
      for (const element of targets) {
        finish(element); element.classList.remove(...motionClasses);
        element.style.removeProperty('--motion-entry-delay');
      }
      for (const item of visuals.values()) resetVisual(item);
      targets.clear(); pending.clear(); visuals.clear(); activeVisuals.clear();
      root.classList.remove('motion-enabled');
      instances.delete(root);
    }
  };
  // A BFCache visit keeps the instance alive; actual unload removes every hook.
  addEventListener('pagehide', event => { if (!event.persisted) instance.destroy(); }, listens);
  addEventListener('pageshow', resize, listens);
  instances.set(root, instance);
  preferences();
  return instance;
}
