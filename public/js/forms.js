// Decisão D6: o CV vai em multipart (sem base64) e tem no máximo 4 MB, porque a Vercel recusa pedidos acima de ~4,5 MB.
const MAX_CV = 4 * 1024 * 1024;
const UNCERTAIN = 'Não foi possível confirmar o envio. Verifique a ligação antes de repetir o pedido.';
async function send(path, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(path, { method: 'POST', credentials: 'same-origin', ...init, signal: controller.signal });
    // O 413 da própria Vercel (pedido acima do limite) vem em texto, não em JSON.
    const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    const result = type === 'application/json' ? await response.json().catch(() => null) : null;
    if (!response.ok) {
      const error = result?.error;
      throw new Error(typeof error === 'string' && error.trim() ? error
        : response.status === 413 ? 'O pedido excede o limite permitido.' : 'Não foi possível concluir o pedido.');
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error(UNCERTAIN);
    return result;
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) throw new Error(UNCERTAIN);
    throw error;
  } finally { clearTimeout(timer); }
}
export function api(path, body) {
  if (typeof FormData !== 'undefined' && body instanceof FormData) return send(path, { body });
  return send(path, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
}
export async function submitPublic(path, body) {
  const { message } = await api(path, body);
  if (typeof message !== 'string' || !message.trim()) throw new Error(UNCERTAIN);
  return message;
}
function feedback(form, message, error = false) {
  const node = form.querySelector('[data-form-feedback]');
  node.textContent = message;
  node.classList.toggle('is-error', error);
  node.focus({ preventScroll: true });
  return node;
}
// Depois de um envio, a mensagem tem de se ver: no iPhone, enviar com Enter a partir do e-mail deixava-a fora do ecrã.
// Conta com o teclado (visualViewport) e com o cabeçalho fixo da capa; se já está à vista, a página não se mexe.
// Só para respostas a um envio: uma falha ao carregar a página não desloca o visitante até ao formulário.
function reveal(node) {
  const root = document.documentElement, view = globalThis.visualViewport;
  const top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? root.clientHeight);
  const header = document.querySelector('.header')?.getBoundingClientRect().bottom ?? 0;
  const rect = node.getBoundingClientRect();
  if (!(rect.top < Math.max(top, header) || rect.bottom > bottom)) return;
  node.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
async function checkCv(file) {
  if (!file || typeof file === 'string' || file.size === 0 || file.size > MAX_CV || !/\.pdf$/i.test(file.name)) throw new Error('Escolha um currículo em PDF, até 4 MB.');
  const start = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (new TextDecoder().decode(start) !== '%PDF-') throw new Error('O ficheiro escolhido não é um PDF válido.');
  // O mesmo critério do servidor: um PDF cortado ou só com o cabeçalho não tem %%EOF nos últimos 2048 bytes.
  const end = new Uint8Array(await file.slice(-2048).arrayBuffer());
  if (!new TextDecoder().decode(end).includes('%%EOF')) throw new Error('Não foi possível ler o currículo. Guarde-o novamente em PDF e tente outra vez.');
  return file;
}
// Candidatura em multipart: os campos de texto, uma entrada `stores` por loja, `privacy` = "true" e o CV como ficheiro.
function careerForm(payload, cv) {
  const body = new FormData();
  for (const key of ['name', 'email', 'phone', 'message', 'website']) body.append(key, payload[key] ?? '');
  for (const store of payload.stores) body.append('stores', store);
  body.append('privacy', payload.privacy ? 'true' : 'false');
  body.append('cv', cv, cv.name);
  return body;
}
// Revisão final (I4): com os formulários fechados, o aviso aparece logo no topo e os campos ficam desativados,
// em vez de o visitante só descobrir no fim, por cima do botão.
const CLOSED = {
  message: { title: 'De momento não é possível enviar mensagens por aqui.', text: 'Para falar connosco, contacte a sua loja por telefone.', link: true },
  career: { title: 'De momento não é possível enviar candidaturas por aqui.', text: 'Se quiser trabalhar connosco, contacte por telefone a loja que lhe interessa.', link: true },
  newsletter: { title: 'De momento não é possível fazer a inscrição na newsletter.', text: 'Entretanto, pode consultar aqui no site o folheto e os horários das lojas.', link: false }
};
export function closeForm(form) {
  if (form.querySelector('[data-form-closed]')) return;
  const copy = CLOSED[form.dataset.publicForm] || CLOSED.message;
  const notice = document.createElement('div');
  notice.className = 'form-closed-notice';
  notice.dataset.formClosed = '';
  notice.setAttribute('role', 'status');
  const title = document.createElement('strong'), text = document.createElement('p');
  title.textContent = copy.title; text.textContent = copy.text;
  notice.append(title, text);
  if (copy.link) {
    const link = document.createElement('a');
    link.setAttribute('href', '/#lojas'); link.textContent = 'Ver os telefones das lojas →';
    notice.append(link);
  }
  form.prepend(notice);
  form.classList.add('is-closed');
  form.querySelectorAll('input, select, textarea, button').forEach(control => { control.disabled = true; });
}
function kindUnavailable(kind) {
  return kind === 'newsletter'
    ? 'A inscrição na newsletter está indisponível.'
    : 'Para falar com a equipa, use os contactos da sua loja.';
}
async function mountForms() {
  const forms = [...document.querySelectorAll('[data-public-form]')];
  if (!forms.length) return;
  for (const form of forms) {
    const cv = form.querySelector('input[name="cv"]');
    const filename = form.querySelector('[data-cv-name]');
    if (cv && filename) {
      const empty = filename.textContent;
      cv.addEventListener('change', () => {
        filename.textContent = cv.files?.[0]?.name || empty;
      });
      form.addEventListener('reset', () => { filename.textContent = empty; });
    }
  }
  try {
    const unavailable = 'O serviço está indisponível. Tente novamente mais tarde.';
    const configResponse = await fetch('/api/communications/config', { cache: 'no-store' });
    if (!configResponse.ok) throw new Error(unavailable);
    const config = await configResponse.json();
    const available = config.available && !config.testMode;
    let stores = [];
    if (available && forms.some(form => form.querySelector('[data-stores], [data-store-checks]'))) {
      const storesResponse = await fetch('/data/lojas.json', { cache: 'no-store' });
      if (!storesResponse.ok) throw new Error(unavailable);
      stores = await storesResponse.json();
    }
    for (const form of forms) {
      const select = form.querySelector('[data-stores]');
      const checks = form.querySelector('[data-store-checks]');
      for (const store of stores) {
        if (select) { const option = document.createElement('option'); option.value = store.id; option.textContent = store.nome; select.append(option); }
        if (checks) { const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.name = 'stores'; input.value = store.id; label.append(input, document.createTextNode(store.nome)); checks.append(label); }
      }
      const selected = new URLSearchParams(location.search).get('loja');
      if (select && stores.some(s => s.id === selected)) select.value = selected;
      const mode = form.querySelector('[data-form-mode]');
      if (mode) mode.textContent = available ? '' : kindUnavailable(form.dataset.publicForm);
      form.querySelector('[type=submit]').disabled = !available;
      if (!available) closeForm(form);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        if (button.disabled) return;
        const label = button.innerHTML;
        button.disabled = true; button.textContent = 'A enviar…'; form.setAttribute('aria-busy', 'true');
        try {
          const data = new FormData(form), kind = form.dataset.publicForm;
          const payload = Object.fromEntries([...data].filter(([, value]) => typeof value === 'string'));
          payload.privacy = data.has('privacy'); payload.consent = data.has('consent');
          payload.stores = kind === 'career' ? data.getAll('stores') : data.get('store') ? [data.get('store')] : [];
          let message;
          if (kind === 'career') {
            if (!payload.stores.length) throw new Error('Selecione pelo menos uma loja.');
            const cv = await checkCv(data.get('cv'));
            message = await submitPublic('/api/careers', careerForm(payload, cv));
          } else {
            message = await submitPublic(kind === 'newsletter' ? '/api/newsletter/subscribe' : '/api/messages', payload);
          }
          form.reset(); reveal(feedback(form, message));
        } catch (error) { reveal(feedback(form, error.message, true)); }
        finally { button.disabled = false; button.innerHTML = label; form.removeAttribute('aria-busy'); }
      });
    }
  } catch (error) { for (const form of forms) feedback(form, error.message, true); }
}
function mountNewsletterAction() {
  const form = document.querySelector('[data-newsletter-action]');
  if (!form) return;
  const action = new URLSearchParams(location.search).get('action');
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  history.replaceState(null, '', location.pathname + location.search);
  const valid = ['confirm', 'unsubscribe'].includes(action) && token;
  const button = form.querySelector('button');
  document.querySelector('[data-newsletter-title]').textContent = action === 'unsubscribe' ? 'Até uma próxima visita.' : 'Quase no nosso horizonte.';
  document.querySelector('[data-newsletter-copy]').textContent = !valid ? 'Abra a ligação que recebeu por e-mail para gerir a sua inscrição.' : action === 'unsubscribe' ? 'Quer deixar de receber as nossas novidades e o folheto?' : 'Confirme que quer receber as novidades e o folheto por e-mail. Pode cancelar a qualquer momento.';
  button.textContent = action === 'unsubscribe' ? 'Cancelar subscrição' : 'Confirmar inscrição'; button.disabled = !valid;
  form.onsubmit = async event => {
    event.preventDefault(); button.disabled = true;
    try { const node = feedback(form, await submitPublic('/api/newsletter/action', { action, token })); button.hidden = true; reveal(node); }
    catch (error) { reveal(feedback(form, error.message, true)); button.disabled = false; }
  };
}
mountForms(); mountNewsletterAction();
