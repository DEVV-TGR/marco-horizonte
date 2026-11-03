import assert from 'node:assert/strict';
import fs from 'node:fs';

const records = new Map();
let exists = false, quota = false, blocked = false, opened = 0, closed = 0;
globalThis.indexedDB = {
  databases: async () => exists ? [{ name: 'marco-horizonte', version: 1 }] : [],
  open(name, version) {
    assert.equal(name, 'marco-horizonte'); assert.equal(version, 1); opened++;
    const request = {};
    const database = { objectStoreNames: { contains: () => exists }, close() { closed++; }, createObjectStore() { exists = true; },
      transaction(storeName, mode) {
        assert.equal(storeName, 'content');
        const tx = { abort() { queueMicrotask(() => tx.onabort?.()); }, objectStore() {
          const operation = (type, value, key) => {
            const result = { result: type === 'get' ? structuredClone(records.get(key)) : key };
            queueMicrotask(() => {
              if (type === 'put' && quota) { tx.error = new DOMException('full', 'QuotaExceededError'); tx.onabort?.(); return; }
              if (type === 'put') records.set(key, structuredClone(value));
              if (type === 'delete') records.delete(key);
              tx.oncomplete?.();
            });
            return result;
          };
          return { get: key => operation('get', null, key), put: (value, key) => operation('put', value, key), delete: key => operation('delete', null, key) };
        } };
        return tx;
      }
    };
    request.result = database;
    request.transaction = { abort() { queueMicrotask(() => request.onerror?.()); } };
    queueMicrotask(() => {
      if (blocked) { request.onblocked?.(); request.onsuccess?.(); return; }
      if (!exists) { request.onupgradeneeded?.(); if (!exists) return; }
      request.onsuccess?.();
    });
    return request;
  }
};
const source = fs.readFileSync('public/js/flyer-store.js', 'utf8');
const load = suffix => import(`data:text/javascript;base64,${Buffer.from(`${source}\n// ${suffix}`).toString('base64')}`);
let module = await load('initial');
assert.equal(await module.readFlyer(), undefined);
assert.equal(opened, 0, 'A public read does not create an empty database.');
const flyer = { titulo: 'Teste persistente', inicio: '2026-10-01', fim: '2026-10-31', paginas: 2, nomeFicheiro: 'teste.pdf', blob: new Blob(['%PDF-1.7\nexample'], { type: 'application/pdf' }) };
await module.saveFlyer(flyer);
module = await load('refresh');
assert.equal((await module.readFlyer()).titulo, flyer.titulo);
assert.equal(await (await module.readFlyer()).blob.text(), await flyer.blob.text(), 'PDF bytes survive a new module instance.');
quota = true;
await assert.rejects(module.saveFlyer({ ...flyer, titulo: 'Sem espaço' }), error => error.name === 'QuotaExceededError');
assert.equal((await module.readFlyer()).titulo, flyer.titulo, 'Quota failure keeps the last valid PDF and metadata.');
quota = false;
records.set('flyer', { ...flyer, inicio: '2026-02-30', unknown: true });
await assert.rejects(module.readFlyer(), /conservado/);
assert.equal((await module.readStoredFlyer()).unknown, true, 'Unrecognized metadata remains recoverable.');
await assert.rejects(module.saveFlyer({ ...flyer, paginas: 41 }), /inválidos/);
assert.equal((await module.readStoredFlyer()).unknown, true);
await module.resetFlyer();
assert.equal(await module.readFlyer(), undefined);
blocked = true;
await assert.rejects(module.readFlyer(), /separadores/);
assert.equal(opened, closed, 'Every opened database, including a late blocked success, is closed.');
blocked = false;
exists = false;
delete globalThis.indexedDB.databases;
assert.equal(await module.readFlyer(), undefined);
assert.equal(exists, false, 'The fallback aborts first creation on engines without databases().');
delete globalThis.indexedDB;
await assert.rejects(module.readFlyer(), /armazenamento/);
console.log('Folheto local: schema/keys conservados, refresh, quota, corrupção recuperável, bloqueio, recurso fechado e leitura sem criar BD: PASS');
