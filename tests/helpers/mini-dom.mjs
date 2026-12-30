// DOM mínimo para testar o foco do teclado sem navegador (Tarefa 13). Só cobre o que os testes usam:
// analisa o HTML gerado pelos módulos, procura por seletores simples ([data-x], [data-x="v"], #id, .classe,
// etiqueta e combinações destas, separadas por vírgulas) e segue o elemento focado como o navegador:
// um elemento retirado do documento perde o foco, que passa para o body.
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = text => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ENTITIES[name]);

class Text {
  constructor(text) { this.text = text; this.parent = null; }
  get textContent() { return this.text; }
}

export class Element {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.children = [];
    this.parent = null;
    this.listeners = new Map();
    this.focusCalls = [];
    const element = this;
    this.dataset = new Proxy({}, {
      get: (_, key) => element.getAttribute(`data-${String(key).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`) ?? undefined,
      set: (_, key, value) => { element.setAttribute(`data-${String(key).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`, value); return true; }
    });
    this.classList = {
      contains: name => element.className.split(/\s+/).includes(name),
      add: name => { if (!element.classList.contains(name)) element.className = `${element.className} ${name}`.trim(); },
      remove: name => { element.className = element.className.split(/\s+/).filter(x => x && x !== name).join(' '); },
      toggle: (name, force = !element.classList.contains(name)) => { force ? element.classList.add(name) : element.classList.remove(name); return force; }
    };
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, force = !this.hasAttribute(name)) { force ? this.setAttribute(name, '') : this.removeAttribute(name); return force; }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(value) { this.setAttribute('class', value); }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { this.toggleAttribute('disabled', !!value); if (value && this.ownerDocument.activeElement === this) this.ownerDocument.focused = null; }
  get open() { return this.hasAttribute('open'); }
  set open(value) { this.toggleAttribute('open', !!value); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', !!value); }
  get isConnected() { let node = this; while (node.parent) node = node.parent; return node === this.ownerDocument.documentElement; }
  get textContent() { return this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this.replaceChildren(new Text(String(value))); }
  get innerText() { return this.textContent; }
  set innerHTML(html) { this.replaceChildren(...parse(this.ownerDocument, String(html))); }
  get elements() {
    const nodes = [...this.querySelectorAll('[name]')];
    return Object.assign(Object.fromEntries(nodes.map(node => [node.getAttribute('name'), node])), { [Symbol.iterator]: () => nodes[Symbol.iterator]() });
  }
  // Como no navegador: o valor começa no HTML e deixa de o seguir quando é alterado.
  get value() { return this.currentValue ?? (this.tagName?.toLowerCase() === 'textarea' ? this.textContent : this.getAttribute('value') ?? ''); }
  set value(value) { this.currentValue = String(value); }
  get checked() { return this.currentChecked ?? this.hasAttribute('checked'); }
  set checked(value) { this.currentChecked = !!value; }
  append(...nodes) { for (const node of nodes) { node.parent?.children.splice(node.parent.children.indexOf(node), 1); node.parent = this; this.children.push(node); } }
  prepend(...nodes) { const rest = this.children.splice(0); for (const child of rest) child.parent = null; this.append(...nodes, ...rest); }
  replaceChildren(...nodes) { for (const child of this.children) child.parent = null; this.children = []; this.append(...nodes); }
  before(node) { const siblings = this.parent.children; node.parent = this.parent; siblings.splice(siblings.indexOf(this), 0, node); }
  remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
  contains(node) { for (let current = node; current; current = current.parent) if (current === this) return true; return false; }
  closest(selector) { for (let node = this; node instanceof Element; node = node.parent) if (matches(node, selector)) return node; return null; }
  matches(selector) { return matches(this, selector); }
  *descendants() { for (const child of this.children) if (child instanceof Element) { yield child; yield* child.descendants(); } }
  // Como no navegador, uma NodeList: tem forEach e itera-se, mas não tem map, find nem filter.
  querySelectorAll(selector) { return nodeList([...this.descendants()].filter(node => matches(node, selector))); }
  querySelector(selector) { return [...this.descendants()].find(node => matches(node, selector)) ?? null; }
  addEventListener(name, callback, options = {}) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(callback);
    options.signal?.addEventListener('abort', () => this.listeners.get(name)?.delete(callback), { once: true });
  }
  dispatchEvent(event) {
    event.target ??= this;
    event.stopPropagation ??= () => { event.bubbles = false; };
    const path = [];
    for (let node = this; node; node = node.parent) path.push(node);
    if (path.at(-1) === this.ownerDocument.documentElement) path.push(this.ownerDocument);
    for (const node of path) {
      event.currentTarget = node;
      for (const callback of [...(node.listeners.get(event.type) || [])]) callback(event);
      if (typeof node[`on${event.type}`] === 'function') node[`on${event.type}`](event);
      if (!event.bubbles) break;
    }
  }
  focus(options) {
    this.focusCalls.push(options);
    if (!this.isConnected || this.disabled) return;
    this.ownerDocument.focused = this;
    this.dispatchEvent({ type: 'focusin', bubbles: true, target: this, preventDefault() {} });
  }
  click() { if (!this.disabled) this.dispatchEvent({ type: 'click', bubbles: true, target: this, preventDefault() {} }); }
  showModal() { this.open = true; }
  close() { if (!this.open) return; this.open = false; this.dispatchEvent({ type: 'close', target: this }); }
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0 }; }
}

function nodeList(nodes) {
  const list = { length: nodes.length, item: index => nodes[index] ?? null, forEach: (callback, self) => nodes.forEach(callback, self), [Symbol.iterator]: () => nodes[Symbol.iterator]() };
  nodes.forEach((node, index) => { list[index] = node; });
  return Object.freeze(list);
}

function matchesOne(node, selector) {
  const parts = selector.trim().match(/^([a-z]+)?((?:\[[^\]]+\]|#[\w-]+|\.[\w-]+)*)$/i);
  if (!parts) throw new Error(`Seletor não suportado no mini DOM: ${selector}`);
  if (parts[1] && node.tagName !== parts[1].toUpperCase()) return false;
  for (const [, attribute, id, className] of parts[2].matchAll(/\[([^\]]+)\]|#([\w-]+)|\.([\w-]+)/g)) {
    if (id && node.id !== id) return false;
    if (className && !node.classList.contains(className)) return false;
    if (attribute) {
      const [, name, value] = attribute.match(/^([\w-]+)(?:=["']?([^"']*)["']?)?$/);
      if (!node.hasAttribute(name) || (value !== undefined && node.getAttribute(name) !== value)) return false;
    }
  }
  return true;
}
const matches = (node, selector) => selector.split(',').some(part => matchesOne(node, part));

function parse(document, html) {
  const root = new Element(document, 'template');
  let current = root;
  for (const [, text, closing, tag, attributes] of html.matchAll(/([^<]+)|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[^\s=>]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/gi)) {
    if (text !== undefined) { current.append(new Text(decode(text))); continue; }
    if (closing) { for (let node = current; node !== root; node = node.parent) if (node.tagName === closing.toUpperCase()) { current = node.parent; break; } continue; }
    const element = new Element(document, tag);
    for (const [, name, value = ''] of attributes.matchAll(/([^\s=>]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) element.setAttribute(name, decode(value));
    current.append(element);
    if (!VOID.has(tag.toLowerCase())) current = element;
  }
  return [...root.children];
}

export function createDocument() {
  const document = { listeners: new Map(), focused: null };
  document.documentElement = new Element(document, 'html');
  document.body = new Element(document, 'body');
  document.documentElement.append(document.body);
  Object.defineProperty(document, 'activeElement', { get: () => (document.focused?.isConnected ? document.focused : document.body) });
  document.createElement = tag => new Element(document, tag);
  document.createTextNode = text => new Text(String(text));
  document.querySelector = selector => document.documentElement.querySelector(selector);
  document.querySelectorAll = selector => document.documentElement.querySelectorAll(selector);
  document.addEventListener = Element.prototype.addEventListener.bind(document);
  document.dispatchEvent = event => { for (const callback of [...(document.listeners.get(event.type) || [])]) callback(event); };
  return document;
}

/** Espera até `condition()` ser verdadeira, dando voltas ao ciclo de eventos (para as promessas da página). */
export async function until(condition, message = 'condição') {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error(`Esperou demasiado: ${message}`);
}

/** Importa um módulo do site, trocando os imports relativos pelos ficheiros reais de public/js. */
export async function importPage(fs, file, replacements = {}) {
  const dataModule = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  let source = fs.readFileSync(file, 'utf8');
  for (const [name, path] of Object.entries(replacements)) {
    source = source.replace(new RegExp(`(['"])\\./${name.replace('.', '\\.')}(\\?[^'"]*)?\\1`, 'g'), JSON.stringify(dataModule(fs.readFileSync(path, 'utf8'))));
  }
  return import(dataModule(`${source}\n// ${Math.random()}`));
}
