// Menu de telemóvel partilhado pelo site e pelo painel. No HTML, o botão vem depois das opções do menu:
// ao abrir, o foco passa para a primeira opção; Escape fecha e devolve o foco ao botão; e se o foco sair
// do menu (Tab depois da última opção, por exemplo), o menu fecha, para nunca ficar por cima do conteúdo focado.
const FOCUSABLE = 'a[href],button,input,select,textarea,[tabindex]';

/**
 * @param {{ button: HTMLElement, menu: HTMLElement, labels: { open: string, close: string },
 *   setOpen: (open: boolean) => void, signal?: AbortSignal }} options
 *   `setOpen` mostra ou esconde o menu (classes, inert); é chamado antes de mudar o foco.
 */
export function initMenu({ button, menu, labels, setOpen, signal }) {
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  function set(open) {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? labels.close : labels.open);
    setOpen(open);
  }
  const close = () => { if (isOpen()) set(false); };
  button.onclick = () => {
    const open = !isOpen();
    set(open);
    if (open) [...menu.querySelectorAll(FOCUSABLE)].find(node => !node.disabled && !node.hidden)?.focus();
  };
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isOpen()) return;
    set(false);
    button.focus();
  }, { signal });
  document.addEventListener('focusin', event => {
    if (isOpen() && !menu.contains(event.target) && event.target !== button) set(false);
  }, { signal });
  return { close, isOpen };
}
