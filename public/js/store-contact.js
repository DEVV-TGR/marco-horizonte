import { esc, known, safeUrl, coordinates } from "./utils.js?v=20261014-r2";

// Contact data is shared by the explorer, individual pages and the contact dialog.
export function telephone(value) {
  if (!known(value)) return null;
  const digits = String(value).replace(/[\s().-]/g, "");
  const national = digits.replace(/^(?:\+351|00351)/, "");
  if (!/^\d{9}$/.test(national)) return null;
  const cost = /^2/.test(national)
    ? "Chamada para a rede fixa nacional."
    : /^9[1236]/.test(national)
      ? "Chamada para a rede móvel nacional."
      : /^800/.test(national)
        ? "Chamada gratuita."
        : "Confirme o custo deste número com o seu operador.";
  return { label: String(value).trim(), href: `tel:+351${national}`, cost };
}

export function storeAddress(store) {
  return known(store.morada)
    ? store.morada
    : "Morada postal por confirmar. As direções usam o ponto da loja.";
}

export function storeDirections(store) {
  const destination = coordinates(store)
    ? `${store.coordenadas.lat},${store.coordenadas.lng}`
    : store.morada;
  // A visitor's searched address or coordinates are never appended implicitly.
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export function storePhoto(store) {
  const photo = store?.fotos?.find((item) => {
    if (!item || !known(item.src)) return false;
    const url = safeUrl(item.src);
    if (url === "#") return false;
    return (
      new URL(url).origin ===
      new URL(globalThis.location?.href || "http://localhost/").origin
    );
  });
  return photo
    ? {
        src: safeUrl(photo.src),
        alt: String(photo.alt || `Loja ${store.nome}`),
      }
    : null;
}

export function photoMarkup(store, icon) {
  const photo = storePhoto(store);
  return `<span class="store-thumbnail"><span aria-hidden="true">${icon("bag")}</span>${photo ? `<img src="${esc(photo.src)}" alt="${esc(photo.alt)}" width="64" height="64" loading="lazy" decoding="async" data-store-photo>` : ""}</span>`;
}

export function callMarkup(store, icon) {
  const phone = telephone(store.telefone);
  return phone
    ? `<div class="store-call"><a class="contact-detail" href="${phone.href}">${icon("phone")}<span><small>Telefone</small>${esc(phone.label)}</span></a><small class="call-cost">${esc(phone.cost)}</small></div>`
    : "";
}

export function storeSchedule(store) {
  const schedule = store?.horario && typeof store.horario === "object" ? store.horario : {};
  const record = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {...schedule, semana: record(schedule.semana), excecoes: record(schedule.excecoes)};
}
