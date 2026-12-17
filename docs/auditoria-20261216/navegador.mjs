// Requer o servidor E2E e um perfil Chrome descartável com CDP local na porta 9228.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile, writeFile } from 'node:fs/promises';
import { verificar } from './verificar.mjs';

const origin = `http://localhost:${Number(process.env.PORT) || 3100}`;
const devtools = 'http://127.0.0.1:9228';
const browser = await (await fetch(devtools + '/json/version')).json();
const tab = await (await fetch(devtools + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
let nextId = 0;
const pending = new Map(), exceptions = [], responses = new Map();
ws.addEventListener('message', ({ data }) => {
  const { id, result, error, method, params } = JSON.parse(data);
  if (method === 'Runtime.exceptionThrown') exceptions.push(params.exceptionDetails.exception?.className ?? 'Error');
  if (method === 'Network.responseReceived' && params.type === 'Document') {
    responses.set(new URL(params.response.url).pathname, params.response.status);
  }
  if (!id) return;
  const { resolve, reject, timer } = pending.get(id);
  pending.delete(id);
  clearTimeout(timer);
  if (error) reject(Error(error.message)); else resolve(result);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  const timer = setTimeout(() => reject(Error('CDP timeout: ' + method)), 12_000);
  pending.set(id, { resolve, reject, timer });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.className ?? 'Evaluation error');
  return result.result.value;
}
async function waitFor(expression) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await evaluate(expression).catch(() => false)) return;
    await delay(100);
  }
  throw Error('Estado em falta: ' + expression);
}
async function page(path) {
  await send('Page.navigate', { url: origin + path });
  const { pathname, search } = new URL(path, origin);
  await waitFor(`location.pathname === ${JSON.stringify(pathname)} && location.search === ${JSON.stringify(search)} && document.readyState === 'complete' && document.querySelector('main')`);
  await evaluate('document.fonts.ready.then(() => true)');
}
const formReady = '[data-public-form] [type=submit]:not(:disabled)';
const rows = [], flows = {}, extra = {};
const testEmail = `auditoria-${Date.now()}@example.test`;
const captured = async () => (await fetch(origin + '/__e2e/mail')).json();
async function capturedMessage(predicate) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const message = (await captured()).messages.find(predicate);
    if (message) return message;
    await delay(100);
  }
  throw Error('A mensagem esperada não chegou à captura SMTP local');
}
function examplePdf() {
  const entries = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>'
  ];
  let bytes = '%PDF-1.4\n';
  const offsets = [];
  entries.forEach((value, index) => {
    offsets.push(bytes.length);
    bytes += `${index + 1} 0 obj\n${value}\nendobj\n`;
  });
  const xref = bytes.length;
  bytes += 'xref\n0 4\n0000000000 65535 f \n';
  for (const offset of offsets) bytes += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return bytes + `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
try {
  await Promise.all(['Page.enable','Network.enable','Runtime.enable'].map(method => send(method)));
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Network.setBlockedURLs', { urls: ['https://*', 'http://tile.openstreetmap.org/*'] });
  const dimensions = [[320,568],[375,667],[390,844],[430,932],[768,1024],[1024,768],[1280,720],[1440,900],[1920,1080],[844,390]];
  const paths = ['/', '/contactos/', '/trabalhe-connosco/', '/privacidade/', '/cookies/', '/informacao-legal/', '/login/', '/newsletter/', '/qa-pagina-inexistente'];
  for (const [width, height] of dimensions) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const path of paths) {
      await page(path);
      const layout = await evaluate(`(async () => {
        const root = document.documentElement;
        const overflow = root.scrollWidth - root.clientWidth;
        const top = window.scrollY;
        window.scrollTo({ top: root.scrollHeight, behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(resolve));
        const bottom = window.scrollY;
        const bottomOverflow = root.scrollWidth - root.clientWidth;
        const resources = performance.getEntriesByType('resource').filter(entry => entry.name.startsWith(location.origin));
        return { overflow, bottomOverflow, scrolled: bottom > top, h1: document.querySelectorAll('h1').length,
          title: Boolean(document.title), lang: document.documentElement.lang, requests: resources.length,
          transferBytes: resources.reduce((sum, entry) => sum + entry.transferSize, 0) };
      })()`);
      rows.push({ path, width, height, status: responses.get(path), ...layout });
    }
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await page('/contactos/');
  await waitFor(`document.querySelector(${JSON.stringify(formReady)})`);
  await evaluate(`(() => {
    const form = document.querySelector('[data-public-form]');
    form.elements.email.value = 'auditoria@example.test';
    form.elements.category.value = 'Sugestão';
    form.elements.message.value = 'Sugestão sintética: horários e pão.';
    form.elements.privacy.checked = true;
    const fetchOriginal = window.fetch;
    window.fetch = (...args) => args[0] === '/api/messages'
      ? Promise.resolve(new Response('<html>Serviço em manutenção</html>', { headers: { 'Content-Type': 'text/html' } }))
      : fetchOriginal(...args);
    form.requestSubmit();
  })()`);
  await waitFor(`document.querySelector(${JSON.stringify(formReady)})`);
  flows.respostaInesperada = await evaluate(`({
    preservado: document.querySelector('[name=message]').value !== '',
    mostraErro: document.querySelector('[data-form-feedback]').classList.contains('is-error')
  })`);
  await page('/contactos/');
  await waitFor(`document.querySelector(${JSON.stringify(formReady)})`);
  await evaluate(`(() => {
    const form = document.querySelector('[data-public-form]');
    form.elements.email.value = 'auditoria@example.test';
    form.elements.category.value = 'Sugestão';
    form.elements.message.value = 'Sugestão sintética: horários e pão.';
    form.elements.privacy.checked = true;
    form.requestSubmit();
  })()`);
  await waitFor(`document.querySelector('[data-form-feedback]').textContent.includes('Pedido registado')`);
  const contactMail = await capturedMessage(item => item.text.includes('Sugestão sintética'));
  flows.contactoCapturado = contactMail.replyTo?.includes('@example.test');
  assert.equal(flows.contactoCapturado, true);

  await page('/trabalhe-connosco/');
  await waitFor(`document.querySelector(${JSON.stringify(formReady)})`);
  const cvCount = (await captured()).blobs.filter(item => item.path.startsWith('cv/')).length;
  await evaluate(`(() => {
    const form = document.querySelector('[data-public-form]');
    form.elements.name.value = 'Candidatura sintética';
    form.elements.email.value = ${JSON.stringify(testEmail)};
    form.querySelector('[name=stores]').checked = true;
    form.elements.privacy.checked = true;
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(examplePdf())}], 'cv-auditoria.pdf', { type: 'application/pdf' }));
    form.elements.cv.files = files.files;
    form.requestSubmit();
  })()`);
  await waitFor("document.querySelector('[data-form-feedback]').textContent.includes('Pedido registado')");
  await capturedMessage(item => item.subject.includes('Candidatura') && !item.text.includes(testEmail));
  flows.candidaturaBlobPrivado = (await captured()).blobs.filter(item => item.path.startsWith('cv/')).length === cvCount + 1;
  assert.equal(flows.candidaturaBlobPrivado, true);

  await page('/');
  await waitFor(`document.querySelector(${JSON.stringify(formReady)})`);
  await evaluate(`(() => {
    const form = document.querySelector('[data-public-form=newsletter]');
    form.elements.email.value = ${JSON.stringify(testEmail)};
    form.elements.consent.checked = true;
    form.requestSubmit();
  })()`);
  await waitFor("document.querySelector('[data-form-feedback]').textContent.includes('confirmação')");
  for (const [action, expected] of [['confirm', 'Inscrição confirmada'], ['unsubscribe', 'Subscrição cancelada']]) {
    const message = await capturedMessage(item => item.to.includes(testEmail) && item.text.includes('?action=' + action + '#token='));
    const link = new URL(message.text.match(new RegExp('https?://\\S+action=' + action + '#token=\\S+'))[0]);
    assert.equal(link.origin, origin);
    await page(link.pathname + link.search + link.hash);
    await waitFor("document.querySelector('[data-newsletter-action] button:not(:disabled)')");
    await evaluate("document.querySelector('[data-newsletter-action]').requestSubmit()");
    await waitFor(`document.querySelector('[data-form-feedback]').textContent.includes(${JSON.stringify(expected)})`);
    flows[action === 'confirm' ? 'newsletterConfirmada' : 'newsletterCancelada'] = true;
  }

  const accountSource = await readFile(new URL('../../tests/e2e/server.mjs', import.meta.url), 'utf8');
  const account = accountSource.match(/export const ACCOUNT = \{ email: '([^']+)', password: '([^']+)'/);
  await page('/login/');
  await waitFor("document.querySelector('#login-submit:not(:disabled)')");
  await evaluate(`(() => {
    const form = document.querySelector('#login-form');
    form.elements.email.value = ${JSON.stringify(account[1])};
    form.elements.password.value = 'palavra-passe-incorreta';
    form.requestSubmit();
  })()`);
  await waitFor("document.querySelector('#login-feedback').textContent.length > 0 && !document.querySelector('#login-submit').disabled");
  flows.loginIncorreto = await evaluate("location.pathname === '/login/' && document.querySelector('#login-password').value === ''");
  await evaluate(`(() => {
    const form = document.querySelector('#login-form');
    form.elements.password.value = ${JSON.stringify(account[2])};
    form.requestSubmit();
  })()`);
  await waitFor("location.pathname === '/painel/' && document.querySelector('#panel')?.textContent.length > 50");
  flows.cookiePainel = (await send('Network.getCookies', { urls: [origin] })).cookies.some(cookie =>
    cookie.name === 'mh_panel_session' && cookie.httpOnly && cookie.secure && cookie.sameSite === 'Lax');
  assert.equal(flows.cookiePainel, true);
  for (const [width, height] of [[320,568],[390,844],[844,390],[1440,900]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    rows.push({ path: '/painel/', width, height, status: responses.get('/painel/'), overflow: await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth') });
  }
  if (process.env.MH_AUDIT_EXTRA) {
    extra.seccoesPainel = [];
    for (const section of ['overview', 'flyer', 'specials', 'stores', 'inbox', 'newsletter', 'settings']) {
      const selector = JSON.stringify(`nav [data-section="${section}"]`);
      await evaluate(`document.querySelector(${selector}).click()`);
      await waitFor(`document.querySelector(${selector}).getAttribute('aria-current') === 'page'`);
      extra.seccoesPainel.push(section);
      if (section !== 'inbox') continue;
      await waitFor("document.querySelector('[data-inbox-tab=career]')");
      await evaluate("document.querySelector('[data-inbox-tab=career]').click()");
      const fixture = `[...document.querySelectorAll('.comms-message')].find(row => row.textContent.includes(${JSON.stringify(testEmail)}))`;
      await waitFor(`${fixture}?.querySelector('[data-handle]')`);
      extra.cvDescarregado = await evaluate(`(async () => {
        const row = ${fixture};
        const url = row.querySelector('a[href^="/api/communications/cv/"]').href;
        const response = await fetch(url);
        const file = await response.text();
        return response.ok && response.headers.get('Content-Type') === 'application/pdf'
          && response.headers.get('Cache-Control') === 'no-store' && file === ${JSON.stringify(examplePdf())};
      })()`);
      assert.equal(extra.cvDescarregado, true);
      await evaluate(`(${fixture}).querySelector('[data-handle]').click()`);
      await waitFor(`${fixture}?.querySelector('[data-handle]')?.textContent.includes('Marcar por ler')`);
      extra.candidaturaTratada = true;
    }
  }
  await evaluate("import('/js/auth.js').then(module => module.logout())");
  await waitFor("location.pathname === '/login/'");
  flows.logout = await evaluate("fetch('/api/auth/session').then(response => response.status === 401)");
  assert.equal(flows.logout, true);
  assert.deepEqual(flows.respostaInesperada, { preservado: true, mostraErro: true });

  if (process.env.MH_AUDIT_EXTRA) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await page('/');
    await evaluate("document.querySelector('button.menu').focus()");
    const keypress = async (key, windowsVirtualKeyCode, text) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode });
    };
    await keypress('Enter', 13, '\r');
    const focusEntered = await evaluate("document.querySelector('#navigation').contains(document.activeElement)");
    await keypress('Escape', 27);
    extra.menuTeclado = {
      focusEntered, focusReturned: await evaluate("document.activeElement.matches('button.menu[aria-expanded=false]')")
    };
  }

  if (process.env.MH_AUDIT_SCREENSHOTS) {
    for (const [path, name, width, height] of [['/', 'capa', 390, 844], ['/contactos/', 'contactos', 320, 568]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await page(path);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${process.env.MH_AUDIT_SCREENSHOTS}/${name}-${width}.png`, Buffer.from(data, 'base64'));
    }
  }
} finally {
  console.log(JSON.stringify({ browser: browser.Browser, flows, exceptions, rows, extra }, null, 2));
  ws.close();
  await fetch(devtools + '/json/close/' + tab.id).catch(() => {});
}
verificar({ flows, exceptions, rows, extra });
