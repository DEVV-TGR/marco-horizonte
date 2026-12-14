// This public configuration contains pending company facts, never credentials or staff data.
const root = document.querySelector('[data-legal-page]');
const contactEmail = document.querySelector('[data-public-contact-email]');

function emailLink(address) {
  const link = document.createElement('a');
  link.href = 'mailto:' + encodeURIComponent(address).replace('%40', '@');
  link.textContent = address;
  return link;
}

function publicEmail(value) {
  return typeof value === 'string' && /^[^\s<>@?#]+@[^\s<>@?#]+\.[^\s<>@?#]+$/.test(value.trim()) ? value.trim() : '';
}

async function showLegalIdentity() {
  try {
    const response = await fetch(new URL('../data/legal.json', import.meta.url), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Legal information unavailable');
    const config = await response.json();
    if (config.version !== 1) return;
    document.querySelectorAll('[data-operator-field], [data-legal-field]').forEach(element => {
      const operatorField = element.dataset.operatorField;
      const path = operatorField ? ['operator', operatorField] : element.dataset.legalField.split('.');
      const value = path.reduce((entry, field) => entry?.[field], config);
      if (typeof value !== 'string' || !value.trim()) return;
      const address = operatorField === 'contactEmail' || operatorField === 'privacyEmail' ? publicEmail(value) : '';
      if ((operatorField === 'contactEmail' || operatorField === 'privacyEmail') && !address) return;
      element.replaceChildren(address ? emailLink(address) : value.trim());
      element.closest('.legal-identity-row').hidden = false;
    });
    const address = publicEmail(config.operator?.contactEmail);
    if (address && contactEmail) {
      contactEmail.append(emailLink(address));
      contactEmail.hidden = false;
    }
  } catch {
    // Keep unavailable details hidden if the configuration cannot be loaded.
  }
}

function wireStorageControls() {
  const feedback = document.querySelector('[data-storage-feedback]');
  if (!feedback) return;
  document.querySelector('[data-clear-favorites]')?.addEventListener('click', () => {
    try {
      localStorage.removeItem('mh-favorites');
      window.dispatchEvent(new CustomEvent('mh:favorites-cleared'));
      feedback.textContent = 'As lojas favoritas foram removidas deste navegador.';
    } catch {
      feedback.textContent = 'Não foi possível aceder ao armazenamento. Pode remover os dados deste site nas definições do navegador.';
    }
  });
}

if (root || contactEmail) showLegalIdentity();
if (root) wireStorageControls();
