const api = '/api/auth';

class AccessError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeout = setTimeout(cancel, 10000);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    const response = await fetch(`${api}/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal
    });
    if (!response.headers.get('Content-Type')?.includes('application/json')) {
      throw new AccessError('O serviço de acesso está indisponível. Tente novamente daqui a pouco.');
    }
    const value = await response.json();
    if (!response.ok) throw new AccessError(value.error || 'A sua sessão terminou. Inicie sessão novamente.', response.status);
    return value;
  } catch (error) {
    if (error instanceof AccessError || signal?.aborted) throw error;
    throw new AccessError('Não foi possível verificar o acesso. Verifique a ligação e tente novamente.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

export async function requireSession(options) {
  const session = await request('session', options);
  if (session.authenticated !== true || typeof session.email !== 'string' || !Number.isFinite(session.expiresAt)) {
    throw new AccessError('Não foi possível verificar o acesso.');
  }
  return session;
}

export function loginURL() { return '/login/?next=%2Fpainel%2F'; }
function replacePage(url) {
  if (typeof window.mhNavigate === 'function') window.mhNavigate(url, { replace: true });
  else location.replace(url);
}
export function goToLogin() { replacePage(loginURL()); }

export async function logout() {
  await request('logout', { method: 'POST', body: {} });
  replacePage('/login/?signedOut=1');
}

export function monitorSession(session, onUnavailable) {
  let latest = session, checking = false, disposed = false, paused = false;
  let timer, expiryTimer, pending;
  const stopTimers = () => { clearInterval(timer); clearTimeout(expiryTimer); };

  function cleanup() {
    if (disposed) return;
    disposed = true;
    stopTimers();
    pending?.abort();
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('pagehide', onPageHide);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  function deny() {
    if (disposed || paused) return;
    cleanup();
    document.querySelector('#panel')?.replaceChildren();
    goToLogin();
  }

  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(deny, Math.max(0, latest.expiresAt - Date.now()));
  }

  async function check() {
    if ((checking && !pending?.signal.aborted) || disposed || paused) return;
    checking = true;
    const controller = new AbortController();
    pending = controller;
    try {
      const next = await requireSession({ signal: controller.signal });
      if (disposed || paused || controller.signal.aborted) return;
      latest = next;
      scheduleExpiry();
    } catch (error) {
      if (disposed || paused || controller.signal.aborted) return;
      if (error.status === 401) deny();
      else onUnavailable?.(error);
    } finally {
      if (pending === controller) { pending = null; checking = false; }
    }
  }

  function resume() {
    if (disposed) return;
    paused = false;
    scheduleExpiry();
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) check(); }, 45000);
  }

  function onPageShow(event) {
    if (event.persisted) { resume(); check(); }
  }
  function onPageHide(event) {
    if (!event.persisted) { cleanup(); return; }
    paused = true;
    stopTimers();
    pending?.abort();
  }
  function onVisibilityChange() { if (!document.hidden) check(); }

  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibilityChange);
  resume();
  return cleanup;
}

async function startLogin() {
  const form = document.querySelector('#login-form');
  const button = document.querySelector('#login-submit');
  const feedback = document.querySelector('#login-feedback');
  const password = document.querySelector('#login-password');
  const toggle = document.querySelector('.auth-password-toggle');
  if (!form || !button || !feedback || !password || !toggle) return;
  const next = new URLSearchParams(location.search).get('next') || '/painel/';
  const setBusy = busy => {
    button.disabled = busy;
    form.setAttribute('aria-busy', String(busy));
    button.querySelector('span').textContent = busy ? 'A verificar acesso…' : 'Iniciar sessão';
  };
  toggle.onclick = () => {
    const visible = password.type === 'password';
    password.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', visible ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe');
    toggle.setAttribute('aria-pressed', String(visible));
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    feedback.textContent = '';
    setBusy(true);
    try {
      const result = await request('login', { method: 'POST', body: { email: form.elements.email.value.trim(), password: form.elements.password.value, next } });
      if (result.authenticated !== true || result.redirect !== '/painel/') throw new AccessError('Não foi possível verificar o acesso.');
      password.value = '';
      replacePage(result.redirect);
    } catch (error) {
      feedback.textContent = error.message;
      setBusy(false);
      if (error.status === 401) { password.value = ''; password.focus(); }
    }
  };
  try { await requireSession(); replacePage('/painel/'); }
  catch (error) {
    if (error.status !== 401) feedback.textContent = error.message;
    else {
      const params = new URLSearchParams(location.search);
      if (params.has('passwordUpdated')) feedback.textContent = 'Palavra-passe atualizada. Inicie sessão com a nova palavra-passe.';
      else if (params.has('signedOut')) feedback.textContent = 'A sessão foi terminada.';
    }
    setBusy(false);
  }
}

async function startPasswordForm(action) {
  const view = document.querySelector('#password-view');
  const form = document.querySelector('#password-form');
  const title = document.querySelector('#password-title');
  const intro = document.querySelector('#password-intro');
  const feedback = document.querySelector('#password-feedback');
  const submit = document.querySelector('#password-submit');
  const recovery = action === 'recovery';
  const reset = action === 'reset';

  document.querySelector('#login-view').hidden = true;
  view.hidden = false;
  view.closest('section').setAttribute('aria-labelledby', title.id);
  document.querySelector('.auth-skip').setAttribute('href', '#password-title');
  title.tabIndex = -1;
  title.textContent = recovery ? 'Recuperar palavra-passe' : reset ? 'Definir nova palavra-passe' : 'Mudar palavra-passe';
  intro.textContent = recovery ? 'Indique o e-mail associado à sua conta do painel.' : 'Escolha uma palavra-passe com 12 a 512 caracteres. Terá de iniciar sessão novamente.';
  submit.textContent = recovery ? 'Enviar ligação' : 'Guardar palavra-passe';

  const showFields = selector => {
    const group = document.querySelector(selector);
    group.hidden = false;
    for (const input of group.querySelectorAll('input')) {
      input.disabled = false;
      input.required = true;
    }
  };
  if (reset) document.querySelector('#password-new-link').hidden = false;
  const token = reset ? new URLSearchParams(location.hash.slice(1)).get('token') : null;
  if (reset) {
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      feedback.textContent = 'A ligação é inválida. Peça uma nova ligação.';
      return;
    }
  } else if (!recovery) {
    try {
      await requireSession();
    } catch (error) {
      feedback.textContent = error.message;
      return;
    }
    const back = document.querySelector('#password-back');
    back.href = '/painel/';
    back.textContent = 'Voltar ao painel';
    showFields('#current-password-field');
  }
  showFields(recovery ? '#recovery-email-field' : '#new-password-fields');
  submit.disabled = false;

  form.onsubmit = async event => {
    event.preventDefault();
    const fields = form.elements;
    if (!recovery && fields.password.value !== fields.confirmation.value) {
      feedback.textContent = 'As palavras-passe não coincidem.';
      fields.confirmation.focus();
      return;
    }
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    feedback.textContent = '';
    try {
      if (recovery) {
        const result = await request('recovery', { method: 'POST', body: { email: fields.email.value.trim() } });
        feedback.textContent = result.message;
      } else {
        const body = { password: fields.password.value };
        if (reset) body.token = token;
        else body.currentPassword = fields.currentPassword.value;
        await request(reset ? 'reset-password' : 'change-password', { method: 'POST', body });
        form.reset();
        replacePage('/login/?passwordUpdated=1');
        return;
      }
    } catch (error) {
      feedback.textContent = error.message;
    }
    submit.disabled = false;
    form.removeAttribute('aria-busy');
  };
}

if (document.body?.dataset.authPage === 'login') {
  const action = new URLSearchParams(location.search).get('action');
  if (['recovery', 'reset', 'change'].includes(action)) startPasswordForm(action);
  else startLogin();
}
