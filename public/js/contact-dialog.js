import { esc, known } from "./utils.js?v=20261014-r2";
import {
  telephone,
  storeAddress,
  storeDirections,
  photoMarkup,
} from "./store-contact.js?v=20261014-r2";

let activeClose;
export function closeStoreContact() {
  activeClose?.();
}

export function openStoreContact(stores, icon, initialId) {
  closeStoreContact();
  const opener = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "store-contact-dialog";
  dialog.setAttribute("aria-labelledby", "contact-dialog-title");
  dialog.innerHTML = `<header><div><span class="eyebrow">CONTACTOS DIRETOS</span><h2 id="contact-dialog-title">Contactar a sua loja</h2></div><button type="button" class="icon-btn" data-contact-close aria-label="Fechar contactos">${icon("close")}</button></header><div class="contact-dialog-body"><label for="contact-store">Escolha a loja</label><select id="contact-store"><option value="">Selecione uma das nove lojas</option>${stores.map((store) => `<option value="${esc(store.id)}">${esc(store.nome)}</option>`).join("")}</select><div id="contact-store-details" aria-live="polite" aria-atomic="true"></div></div>`;
  document.body.append(dialog);
  const select = dialog.querySelector("select");
  const details = dialog.querySelector("#contact-store-details");
  const events = new AbortController();
  let disposed = false;
  function cleanup() {
    if (disposed) return;
    disposed = true;
    events.abort();
    ownerObserver?.disconnect();
    dialog.remove();
    activeClose = undefined;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  function close() {
    if (dialog.open) dialog.close();
    cleanup();
  }
  function render() {
    const store = stores.find((item) => item.id === select.value);
    if (!store) {
      details.innerHTML =
        '<p class="contact-prompt">Consulte o telefone, a morada e o percurso da sua loja.</p>';
      return;
    }
    const phone = telephone(store.telefone);
    const email =
      store.confirmada &&
      known(store.email) &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(store.email)
        ? store.email
        : null;
    details.innerHTML = `<div class="contact-store-heading">${photoMarkup(store, icon)}<h3>${esc(store.nome)}</h3></div><p class="contact-store-address">${icon("pin")}${esc(storeAddress(store))}</p>${store.moradaPendente ? `<p class="contact-data-note">${esc(store.moradaPendente)}</p>` : ""}${phone ? `<p class="contact-phone"><a href="${phone.href}">${esc(phone.label)}</a><small>${esc(phone.cost)}</small></p>` : '<p class="contact-data-note">Telefone por confirmar. Consulte a ficha da loja ou obtenha direções.</p>'}${!store.confirmada ? '<p class="contact-data-note">Dados de fontes públicas; confirmação pela loja pendente.</p>' : ""}${email ? `<p><a href="mailto:${esc(email)}">${esc(email)}</a></p>` : ""}<div class="contact-direct-actions">${phone ? `<a class="btn orange" href="${phone.href}">Ligar ${icon("phone")}</a>` : ""}<a class="btn outline" href="${esc(storeDirections(store))}" target="_blank" rel="noopener noreferrer">Obter direções ${icon("arrow")}</a></div><p class="external-note">As direções abrem o Google Maps, um serviço externo. A sua localização não é enviada por este site.</p>`;
  }
  select.addEventListener("change", render, { signal: events.signal });
  dialog
    .querySelector("[data-contact-close]")
    .addEventListener("click", close, { signal: events.signal });
  dialog.addEventListener("close", cleanup, { signal: events.signal });
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      close();
    },
    { signal: events.signal },
  );
  dialog.addEventListener(
    "error",
    (event) => {
      if (event.target.matches?.("[data-store-photo]")) event.target.remove();
    },
    { capture: true, signal: events.signal },
  );
  // Native dialog handles Tab confinement. Observe the owner so route replacement also closes it.
  const owner = document.querySelector("#conteudo");
  const ownerObserver =
    typeof MutationObserver === "function"
      ? new MutationObserver(() => {
          if (owner && !owner.isConnected) close();
        })
      : null;
  ownerObserver?.observe(document.querySelector("#app") || document.body, {
    childList: true,
  });
  activeClose = close;
  select.value = stores.some((store) => store.id === initialId)
    ? initialId
    : "";
  render();
  dialog.showModal();
  select.focus();
  return close;
}
