import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { verificar } from '../docs/auditoria-20261216/verificar.mjs';

const sample = () => ({ rows: [{ path: '/', status: 200, overflow: 0, bottomOverflow: 0, title: true, h1: 1 }], exceptions: [] });
test('a auditoria recusa overflow, exceções, HTTP errado e falha de foco, em vez de só os registar', () => {
  const mutations = [
    report => { report.rows[0].overflow = 15; },
    report => { report.rows[0].bottomOverflow = 15; },
    report => { report.rows[0].initialOverflow = 15; },
    report => { report.rows[0].finalOverflow = 15; },
    report => { report.exceptions.push('TypeError'); },
    report => { report.rows[0].status = 500; },
    report => { report.rows[0].title = false; },
    report => { report.rows[0].h1 = 0; },
    report => { report.rows = []; },
    report => { report.extra = { menuTeclado: { focusEntered: false, focusReturned: true } }; },
    report => { report.engines = { firefox: { exceptions: [], menu: { expanded: 'true', focusEntered: true, focusReturned: false } } }; },
    report => { report.engines = { webkit: { exceptions: ['TypeError'], menu: {} } }; },
    report => { report.engines = { webkit: { error: 'TimeoutError' } }; },
    report => { report.flows = { loginIncorreto: false }; }
  ];
  for (const mutate of mutations) {
    const report = sample(); mutate(report);
    assert.throws(() => verificar(report), mutate.toString());
  }
});

test('os relatórios finais entregues cumprem os critérios medidos', () => {
  for (const name of ['chrome-depois.json', 'compatibilidade.json']) {
    verificar(JSON.parse(fs.readFileSync(`docs/auditoria-20261216/${name}`)));
  }
});
