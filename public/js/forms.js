const MAX_CV = 5 * 1024 * 1024;
export async function api(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Não foi possível concluir o pedido.');
    return result;
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) throw new Error('Não foi possível confirmar o envio. Verifique a ligação antes de repetir o pedido.');
    throw error;
  } finally { clearTimeout(timer); }
}
function feedback(form, message, error = false) {
  const node = form.querySelector('[data-form-feedback]');
  node.textContent = message;
  node.classList.toggle('is-error', error);
  node.focus({ preventScroll: true });
}
async function fileBase64(file) {
  if (!file || file.size === 0 || file.size > MAX_CV || !/\.pdf$/i.test(file.name)) throw new Error('Escolha um currículo em PDF, até 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.slice(0, 5)).startsWith('%PDF-')) throw new Error('O ficheiro escolhido não é um PDF válido.');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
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
    const [configResponse, storesResponse] = await Promise.all([fetch('/api/communications/config', { cache: 'no-store' }), fetch('/data/lojas.json', { cache: 'no-store' })]);
    if (!configResponse.ok || !storesResponse.ok) throw new Error('O serviço está indisponível. Tente novamente mais tarde.');
    const [config, stores] = await Promise.all([configResponse.json(), storesResponse.json()]);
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
      const available = config.available && !config.testMode;
      if (mode) mode.textContent = available ? '' : kindUnavailable(form.dataset.publicForm);
      form.querySelector('[type=submit]').disabled = !available;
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
          if (kind === 'career') {
            if (!payload.stores.length) throw new Error('Selecione pelo menos uma loja.');
            payload.fileBase64 = await fileBase64(data.get('cv')); payload.filename = data.get('cv').name;
          }
          const endpoint = kind === 'newsletter' ? '/api/newsletter/subscribe' : kind === 'career' ? '/api/careers' : '/api/messages';
          const result = await api(endpoint, payload);
          form.reset(); feedback(form, result.message);
        } catch (error) { feedback(form, error.message, true); }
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
    try { feedback(form, (await api('/api/newsletter/action', { action, token })).message); button.hidden = true; }
    catch (error) { feedback(form, error.message, true); button.disabled = false; }
  };
}
mountForms(); mountNewsletterAction();
