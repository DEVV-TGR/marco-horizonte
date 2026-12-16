import { leafletActive } from './utils.js?v=20261014-r2';

const target = document.querySelector('[data-publication-static]');
if (target) {
  target.style.display = 'contents';
  let entries = [];
  let previous = '';
  const publications = [
    { href: '/#folheto', text: 'Folheto', special: false },
    { href: '/#promocoes-especiais', text: 'Promoções especiais', special: true }
  ];
  const sync = () => {
    const active = publications.filter(({ special }) =>
      entries.some(entry => (entry.id >= 3) === special && !entry.exemplo && leafletActive(entry)));
    const key = active.map(link => link.href).join(' ');
    if (key === previous) return;
    previous = key;
    target.replaceChildren(...active.map(({ href, text }) => {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = text;
      return link;
    }));
  };

  const start = () => setInterval(sync, 30_000);
  let timer = start();
  window.addEventListener('pagehide', () => clearInterval(timer));
  window.addEventListener('pageshow', event => {
    if (event.persisted) { sync(); timer = start(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync();
  });
  try {
    const response = await fetch('/data/folheto.json?calendario', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data)) entries = data;
      sync();
    }
  } catch {
    // Com o calendário indisponível, não se mostram ligações para publicações.
  }
}
