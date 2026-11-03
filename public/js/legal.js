// This public configuration contains pending company facts, never credentials or staff data.
const root = document.querySelector('[data-legal-page]');

async function showLegalIdentity() {
  const status = document.querySelector('[data-legal-status]');
  try {
    const response = await fetch(new URL('../data/legal.json', import.meta.url), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Legal information unavailable');
    const config = await response.json();
    if (config.version !== 1 || !['draft', 'approved'].includes(config.status)) {
      // A company decision also needs a review of the text; changing a flag does not publish a policy.
      if (status) status.textContent = 'A configuração exige revisão. Esta informação continua em rascunho.';
      return;
    }
    if (config.status === 'approved' && config.productionApproved === true) document.querySelectorAll('.legal-draft').forEach(element => element.hidden = true);
    document.querySelectorAll('[data-operator-field]').forEach(element => {
      const value = config.operator?.[element.dataset.operatorField];
      element.textContent = typeof value === 'string' && value.trim() ? value : 'Por confirmar pelo operador';
    });
    const pending = document.querySelector('[data-legal-pending]');
    if (pending && Array.isArray(config.pendingFields)) {
      const fragment = document.createDocumentFragment();
      config.pendingFields.filter(value => typeof value === 'string').forEach(value => {
        const item = document.createElement('li');
        item.textContent = value;
        fragment.append(item);
      });
      pending.replaceChildren(fragment);
    }
  } catch {
    if (status) status.textContent = 'Rascunho da demo. A identificação e os contactos do operador continuam por confirmar.';
  }
}

function wireFavoritesRemoval() {
  const button = document.querySelector('[data-clear-favorites]');
  const feedback = document.querySelector('[data-storage-feedback]');
  if (!button || !feedback) return;
  button.addEventListener('click', () => {
    try {
      localStorage.removeItem('mh-favorites');
      window.dispatchEvent(new CustomEvent('mh:favorites-cleared'));
      feedback.textContent = 'As lojas favoritas foram removidas deste navegador.';
    } catch {
      feedback.textContent = 'Não foi possível aceder ao armazenamento. Pode remover os dados deste site nas definições do navegador.';
    }
  });
}

async function showContentMode() {
  const note = document.querySelector('[data-content-mode-note]');
  if (!note) return;
  try {
    const response = await fetch(new URL('../data/config.json', import.meta.url), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return;
    const config = await response.json();
    note.textContent = config.contentMode === 'server'
      ? 'Esta instância está no modo partilhado opcional: as lojas e os folhetos guardados pela equipa são enviados ao servidor e armazenados numa base SQLite privada. São publicados após gravação autorizada. Os dados locais anteriores não são migrados automaticamente. Os prazos e cópias de segurança de produção continuam por confirmar.'
      : 'Esta instância está no modo local da demo: as alterações das lojas e o folheto ficam neste navegador. Não são enviados para uma base de dados partilhada. O site também dispõe de um modo partilhado opcional, que exige ativação e configuração pelo operador.';
  } catch {
    note.textContent = 'Não foi possível confirmar o modo desta instância. No modo local, o conteúdo do painel fica no navegador; o modo partilhado opcional envia-o ao servidor. A configuração tem de ser confirmada antes de guardar dados reais.';
  }
}

if (root) {
  showLegalIdentity();
  showContentMode();
  wireFavoritesRemoval();
}
