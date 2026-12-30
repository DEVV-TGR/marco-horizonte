import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const utilities = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync('public/js/utils.js')).toString('base64')}`);
const config = JSON.parse(fs.readFileSync('conteudo/base/config.json'));
const timers = new Map(), requests = [], geolocations = [], selected = [];
let sequence = 0;
function element() {
  const listeners = new Map();
  return { isConnected: true, disabled: false, hidden: false, value: '', textContent: '', innerHTML: '', dataset: {}, attributes: {}, children: [], listeners,
    setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
    addEventListener(name, callback, options = {}) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); options.signal?.addEventListener('abort', () => listeners.get(name).delete(callback), { once: true }); },
    dispatch(name, event = {}) { for (const callback of [...(listeners.get(name) || [])]) callback({ preventDefault() {}, ...event }); },
    contains(node) { return node === this; }, querySelectorAll() { return []; }, focus() {}
  };
}
const nodes = new Map(['location-form', 'location-query', 'location-status', 'location-choices', 'location-clear', 'device-location', 'address-search'].map(id => [`#${id}`, element()]));
const document = Object.assign(element(), { querySelector: selector => nodes.get(selector), activeElement: null });
const window = Object.assign(element(), { isSecureContext: true });
const context = vm.createContext({
  e: utilities.esc, document, window, navigator: { geolocation: { getCurrentPosition(success, failure, options) { geolocations.push({ success, failure, options }); } } },
  AbortController, URL, URLSearchParams,
  setTimeout(callback, delay) { const id = ++sequence; timers.set(id, { callback, delay }); return id; }, clearTimeout: id => timers.delete(id),
  fetch(url, options) { return new Promise(resolve => requests.push({ url, options, resolve })); }
});
vm.runInContext(fs.readFileSync('public/js/nearest.js', 'utf8').replace(/^import .*\n/gm, '').replace(/export /g, ''), context);
const init = () => context.initLocation(config.geocodificacao, config.textos.proximidade, value => selected.push(value));
const node = id => nodes.get(`#${id}`);
const tick = () => new Promise(resolve => setImmediate(resolve));
const input = query => { node('location-query').value = query; node('location-query').dispatch('input'); };
const submit = () => node('location-form').dispatch('submit');
const candidates = name => ({ candidates: [
  { address: `${name}, Porto`, score: 100, location: { x: -8.6, y: 41.15 }, attributes: { Country: 'PRT', City: 'Porto' } },
  { address: `${name}, Gaia`, score: 90, location: { x: -8.61, y: 41.12 }, attributes: { Country: 'PRT', City: 'Gaia' } }
] });
const resolve = (index, json) => requests[index].resolve({ ok: true, json: async () => json });

const markup = context.locationMarkup(config.textos.proximidade, config.geocodificacao);
assert.doesNotMatch(markup.match(/<input id="location-query"[^>]*>/)[0], /\bdisabled\b/);
assert.doesNotMatch(markup.match(/<button[^>]*id="address-search"[^>]*>/)[0], /\bdisabled\b/);
assert.doesNotMatch(markup, /location-activate|(?:Ativar|Desativar) pesquisa de moradas/);
assert.match(markup, /endereço IP/);
let cleanup = init();
assert.equal(requests.length, 0, 'Initialization never contacts Esri.');
assert.equal(timers.size, 0);
node('location-query').dispatch('focus');
assert.equal(requests.length, 0, 'Focusing the field never contacts Esri.');
input('Ru');
assert.equal(timers.size, 0, 'Typing alone does not schedule a request.');
node('location-form').dispatch('submit');
assert.equal(requests.length, 0);
assert.equal(geolocations.length, 0, 'Geolocation is never requested during initialization.');

input('Rua primeira');
assert.equal(requests.length, 0, 'Typing never sends the address.');
assert.equal(timers.size, 0);
submit();
assert(requests[0].url.pathname.endsWith('/findAddressCandidates'));
input('Rua segunda'); submit();
assert(requests[0].options.signal.aborted, 'A new query aborts the previous network request.');
assert.equal(requests[1].options.credentials, 'omit');
assert.equal(requests[1].options.referrerPolicy, 'no-referrer');
resolve(1, candidates('Rua segunda')); await tick();
assert.match(node('location-choices').innerHTML, /Rua segunda/);
resolve(0, candidates('Rua primeira')); await tick();
assert.doesNotMatch(node('location-choices').innerHTML, /Rua primeira/, 'A late response cannot replace a newer result.');

input('Rua terceira');
node('location-form').dispatch('submit');
assert.equal(requests.length, 3, 'Submitting searches immediately without an activation step.');
assert(requests[2].url.pathname.endsWith('/findAddressCandidates'));
assert.equal([...timers.values()].filter(timer => timer.delay === 450).length, 0, 'No background lookup is scheduled.');
resolve(2, { candidates: [{ address: 'Rua terceira, Porto', score: 100, location: { x: -8.6, y: 41.15 }, attributes: { Country: 'PRT', Addr_type: 'PointAddress', City: 'Porto' } }] });
await tick();
assert.equal(selected.at(-1).source, 'esri');
assert.equal(selected.at(-1).label, 'Rua terceira, Porto');

node('device-location').dispatch('click');
const afterGpsReset = selected.length;
node('location-query').dispatch('keydown', { key: 'Escape' });
geolocations[0].success({ coords: { latitude: 41.1, longitude: -8.1, accuracy: 20 } });
assert.equal(selected.length, afterGpsReset, 'Cancelling discards a pending device location callback.');
node('device-location').dispatch('click');
geolocations[1].success({ coords: { latitude: 41.2, longitude: -8.2, accuracy: 20 } });
assert.equal(selected.at(-1).source, 'device');
assert.equal(requests.length, 3, 'Device coordinates never reach the geocoder.');
node('device-location').dispatch('click');
const beforeCleanup = selected.length;
node('location-form').dispatch('focusout');
cleanup(); cleanup();
assert.equal(timers.size, 0);
geolocations[2].success({ coords: { latitude: 40, longitude: -9 } });
assert.equal(selected.length, beforeCleanup, 'Cleanup discards late device location.');
for (const fixture of [...nodes.values(), document, window]) for (const listeners of fixture.listeners.values()) assert.equal(listeners.size, 0);

// O botão fica desativado enquanto espera e perde o foco; no telemóvel a pessoa também desliza a página.
const runTimers = delay => { for (const [id, timer] of [...timers]) if (timer.delay === delay) { timers.delete(id); timer.callback(); } };
const leaveForm = () => { document.activeElement = null; node('location-form').dispatch('focusout'); runTimers(0); };
const position = { coords: { latitude: 41.2, longitude: -8.2, accuracy: 20 } };
for (const [reason, leave] of [['o botão perder o foco', leaveForm], ['um toque fora do formulário', () => document.dispatch('pointerdown', { target: null })]]) {
  cleanup = init();
  node('device-location').dispatch('click');
  const slow = geolocations.at(-1), before = selected.length;
  leave();
  assert.equal(node('location-status').textContent, config.textos.proximidade.geoProcurar, `A espera continua visível depois de ${reason}.`);
  assert.equal(node('device-location').disabled, true);
  slow.success(position);
  assert.equal(selected.length, before + 1, `A localização lenta é aceite depois de ${reason}.`);
  assert.equal(selected.at(-1).source, 'device');
  assert.equal(node('device-location').disabled, false);

  node('device-location').dispatch('click'); leave();
  geolocations.at(-1).failure({ code: 1 });
  assert.equal(node('location-status').textContent, config.textos.proximidade.geoRecusada, 'Uma recusa tardia é explicada.');
  assert.equal(node('device-location').disabled, false);

  node('device-location').dispatch('click'); leave(); runTimers(13000);
  assert.equal(node('location-status').textContent, config.textos.proximidade.geoTempo, 'Sem resposta, a espera termina com um aviso.');
  assert.equal(node('device-location').disabled, false);

  node('device-location').dispatch('click'); leave();
  const replaced = geolocations.at(-1); input('Penafiel');
  const afterTyping = selected.length; replaced.success(position);
  assert.equal(selected.length, afterTyping, 'Escrever uma morada continua a cancelar a localização pendente.');
  assert.equal(node('location-query').value, 'Penafiel');
  cleanup();
}
// Uma pesquisa de morada continua a ser cancelada ao sair do formulário.
cleanup = init(); input('Rua abandonada'); submit(); leaveForm();
assert(requests.at(-1).options.signal.aborted);
assert.equal(node('location-status').textContent, '');
cleanup(); requests.pop();

cleanup = init();
input('Rua removida'); submit();
node('location-form').isConnected = false;
resolve(3, candidates('Resposta removida')); await tick();
assert.doesNotMatch(node('location-choices').innerHTML, /Resposta removida/);
cleanup();
assert(requests[3].options.signal.aborted, 'Cleanup aborts requests even after the form is removed.');
console.log('Localização: sem pedidos no arranque, pesquisa direta, sem envio durante escrita, sem geocoding do dispositivo, localização lenta, abort/stale response e cleanup: PASS');
