import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { leafletActive } from '../public/js/utils.js';

const source = readFileSync('public/js/publication-nav.js', 'utf8').replace(/^import .*\n/, '');
for (const ids of [[], [1], [3], [1, 3]]) {
  let now = new Date('2026-07-01T12:00:00Z');
  let sync;
  let children = [];
  const events = new Map();
  const listen = (name, callback) => events.set(name, callback);
  const target = { style: {}, replaceChildren(...links) { children = links; } };
  const entries = [1, 3].map(id => ({
    id, caminho: `teste-${id}.pdf`,
    inicio: ids.includes(id) ? '2026-07-01' : '2026-07-02', fim: '2026-07-02'
  }));
  await vm.runInNewContext(`(async () => { ${source} })()`, {
    document: {
      querySelector: () => target, createElement: () => ({}),
      addEventListener: listen, hidden: false
    },
    window: { addEventListener: listen },
    fetch: async () => ({ ok: true, json: async () => entries }),
    leafletActive: value => leafletActive(value, now),
    setInterval(callback) { sync = callback; return 1; }, clearInterval() {}
  });
  assert.deepEqual(children.map(link => link.href), ids.map(id => id === 1 ? '/#folheto' : '/#promocoes-especiais'));
  now = new Date('2026-07-02T22:59:59.999Z');
  sync();
  assert.equal(children.length, 2, 'todos os períodos ainda são inclusivos no último dia em Lisboa');
  now = new Date('2026-07-02T23:00:00.000Z');
  events.get('visibilitychange')();
  assert.equal(children.length, 0, 'as ligações desaparecem ao regressar ao separador após o fim da validade');
}
console.log('Navegação das páginas estáticas: zero, uma e duas publicações e validade em Lisboa: PASS');
