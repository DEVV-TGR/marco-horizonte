// Loaded synchronously in <head> so the curtain covers the very first paint.
(() => {
  const bootRoot = document.documentElement;
  const bootMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  const boot = { startedAt: performance.now() };
  if (!bootMedia.matches) {
    bootRoot.classList.add('mh-transition-pending');
    boot.fallback = setTimeout(() => {
      document.dispatchEvent(new Event('mh:page-ready'));
      bootRoot.classList.remove('mh-transition-pending', 'mh-transition-leaving');
    }, 5000);
  }
  function setup() {
    const root = document.documentElement;
    const curtain = document.querySelector('[data-page-curtain]');
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const MINIMUM_OPENING = 380;
    const EXIT_DURATION = 240;
    let startedAt = boot?.startedAt ?? performance.now();
    let revealed = false, leaving = false, revealTimer, navigationTimer;
    let observer;

    function release() {
      if (revealed) return;
      revealed = true;
      observer?.disconnect();
      clearTimeout(boot?.fallback);
      clearTimeout(revealTimer);
      document.dispatchEvent(new Event('mh:page-ready'));
      root.classList.remove('mh-transition-pending');
    }
    function checkReady() {
      if (revealed || document.readyState === 'loading') return;
      if (document.querySelector('#app[aria-busy="true"], #panel[aria-busy="true"]')) return;
      observer?.disconnect();
      const delay = media.matches ? 0 : Math.max(0, MINIMUM_OPENING - (performance.now() - startedAt));
      clearTimeout(revealTimer);
      revealTimer = setTimeout(release, delay);
    }

    /** Keep downloads, external destinations, same-page anchors and new tabs native. */
    function transitionDestination(anchor, event, currentURL = location.href) {
      if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
      if (anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('data-no-transition')) return null;
      let next, current;
      try { next = new URL(anchor.href, currentURL); current = new URL(currentURL); } catch { return null; }
      if (!['http:', 'https:'].includes(next.protocol) || next.origin !== current.origin) return null;
      if (next.pathname === current.pathname && next.search === current.search) return null;
      if (/\.[a-z0-9]+$/i.test(next.pathname) && !/\.html?$/i.test(next.pathname)) return null;
      return next.href;
    }

    if (curtain) {
      if (media.matches) release();
      else {
        observer = new MutationObserver(checkReady);
        observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
        document.addEventListener('DOMContentLoaded', checkReady, { once: true });
        checkReady();
      }
      function navigate(destination, { replace = false } = {}) {
        if (leaving) return;
        const commit = () => replace ? location.replace(destination) : location.assign(destination);
        if (media.matches) { commit(); return; }
        leaving = true;
        clearTimeout(revealTimer);
        root.classList.remove('mh-transition-pending');
        root.classList.add('mh-transition-leaving');
        navigationTimer = setTimeout(() => {
          try { commit(); }
          catch { leaving = false; root.classList.remove('mh-transition-leaving'); }
        }, EXIT_DURATION);
      }
      // Authentication redirects use the same exit curtain as ordinary links.
      window.mhNavigate = navigate;
      document.addEventListener('click', event => {
        const destination = transitionDestination(event.target.closest?.('a[href]'), event);
        if (!destination || media.matches) return;
        event.preventDefault();
        navigate(destination);
      });
      window.addEventListener('pageshow', event => {
        if (!event.persisted) return;
        clearTimeout(navigationTimer);
        leaving = false;
        revealed = false;
        startedAt = performance.now();
        root.classList.remove('mh-transition-leaving');
        if (!media.matches) root.classList.add('mh-transition-pending');
        checkReady();
      });
      window.addEventListener('pagehide', () => {
        observer?.disconnect();
        clearTimeout(revealTimer);
        clearTimeout(navigationTimer);
        // A cached page must not restore a half-finished curtain animation.
        root.classList.remove('mh-transition-leaving');
      });
      media.addEventListener('change', () => {
        if (!media.matches) return;
        release();
        root.classList.remove('mh-transition-leaving');
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, { once: true });
  else setup();
})();
