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
    else if (new URLSearchParams(location.search).has('signedOut')) feedback.textContent = 'A sessão foi terminada.';
    setBusy(false);
  }
}

if (document.body?.dataset.authPage === 'login') startLogin();
