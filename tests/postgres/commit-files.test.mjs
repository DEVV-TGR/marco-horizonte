// COMMIT real seguido de perda simulada do reconhecimento: nunca usa serviços externos.
import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { applyMigrations, createDb } from '../../server/db.js';
import { loadConfig } from '../../server/config.js';
import { handle } from '../../server/app.js';
import { createSession } from '../../server/auth.js';
import { publicRequest, submit } from '../../server/communications/forms.js';
import { publishSnapshot, SNAPSHOT } from '../../server/content/publish.js';
import { purge, RETENTION } from '../../server/maintenance.js';
import { startPostgres } from '../server/helpers/postgres.mjs';
import { createFakeBlob, createFakeCdn } from '../server/helpers/fake-blob.mjs';
import { devEnv } from '../server/helpers/request.mjs';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n2 0 obj <</Type /Page>> endobj\n%%EOF\n');
const UNCERTAIN = /Não foi possível confirmar/;

async function setup(t, committed) {
  const cluster = startPostgres();
  const pool = new pg.Pool({ host: cluster.host, database: 'postgres', max: 4 });
  t.after(async () => { await pool.end(); cluster.stop(); });
  const db = createDb(pool);
  await applyMigrations(db, 'db/migrations');
  const blob = createFakeBlob({ now: () => NOW });
  const deps = { db, blob, cdn: createFakeCdn(), config: loadConfig(devEnv), now: () => NOW, waitUntil() {} };
  // Mantém BEGIN, escritas e COMMIT/ROLLBACK reais. Só perde a resposta da fase final.
  const uncertain = createDb({
    query: (...args) => pool.query(...args),
    async connect() {
      const client = await pool.connect();
      return {
        async query(...args) {
          if (args[0] !== 'COMMIT') return client.query(...args);
          await client.query(committed ? 'COMMIT' : 'ROLLBACK');
          throw new Error('lost COMMIT acknowledgement');
        },
        release: error => client.release(error)
      };
    }
  });
  return { db, blob, deps, uncertain };
}

for (const committed of [true, false]) {
  test(`CV com COMMIT incerto (${committed ? 'gravado' : 'não gravado'}): conserva o ficheiro até a limpeza confirmar a referência`, { timeout: 15000 }, async t => {
    const { db, blob, deps, uncertain } = await setup(t, committed);
    const response = await publicRequest(() => submit({ ...deps, db: uncertain }, 'career', {
      name: 'Teste sintético', email: 'teste@example.test', phone: '', message: '',
      stores: ['1'], privacy: true, filename: 'cv.pdf', cv: PDF
    }));
    assert.equal(response.status, 503);
    const error = (await response.json()).error;
    const files = [...blob.privado.files.keys()].filter(path => path.startsWith('cv/'));
    assert.equal(files.length, 1, 'a resposta perdida não autoriza apagar o CV');
    assert.match(error, UNCERTAIN);
    const rows = (await db.query('SELECT cv_pathname FROM submissions')).rows;
    assert.equal(rows.length, committed ? 1 : 0);
    assert.equal((await db.query('SELECT id FROM mail')).rows.length, committed ? 1 : 0);
    if (committed) assert.equal(rows[0].cv_pathname, files[0]);
    await purge(deps, NOW + RETENTION.orphanFiles - 1);
    assert.equal(blob.privado.has(files[0]), true, 'respeita a margem temporal');
    const failed = await purge({ ...deps, db: { query: async () => { throw new Error('offline'); }, transaction: async () => { throw new Error('offline'); } } }, NOW + RETENTION.orphanFiles + 1);
    assert.ok(failed.errors.includes('orphanCvs'));
    assert.equal(blob.privado.has(files[0]), true, 'sem reconciliação não apaga');
    const result = await purge(deps, NOW + RETENTION.orphanFiles + 1);
    assert.deepEqual(result.errors, []);
    assert.equal(blob.privado.has(files[0]), committed);
    assert.equal(result.orphanCvs, committed ? 0 : 1);
  });

  for (const method of ['PUT', 'IMPORT']) {
    test(`folheto por ${method} com COMMIT incerto (${committed ? 'gravado' : 'não gravado'}): preserva PDF e snapshot anterior`, { timeout: 15000 }, async t => {
      const { db, blob, deps, uncertain } = await setup(t, committed);
      await db.query('INSERT INTO accounts (email, password_hash) VALUES ($1, $2)', ['teste@example.test', 'fixture']);
      const token = await createSession(db, 'teste@example.test', NOW);
      await publishSnapshot(deps);
      const previous = blob.privado.json(SNAPSHOT);
      const pathname = 'folhetos/pendentes/' + 'a'.repeat(32) + '.pdf';
      await blob.publico.put(pathname, PDF, { contentType: 'application/pdf' });
      const flyer = { titulo: 'Folheto sintético', inicio: '2026-12-17', fim: '2026-12-18', nomeFicheiro: 'teste.pdf', paginas: 1 };
      const response = await handle(new Request('http://localhost:3000' + (method === 'PUT' ? '/api/flyer' : '/api/content/import'), {
        method: method === 'PUT' ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: `mh_panel_session=${token}` },
        body: JSON.stringify({ flyer, pathname, ...(method === 'IMPORT' ? { stores: [] } : {}) })
      }), { ...deps, db: uncertain });
      assert.equal(response.status, 503);
      const error = (await response.json()).error;
      const files = [...blob.publico.files.keys()];
      assert.equal(files.length, 1, 'só o pendente é apagado; a cópia nova mantém-se');
      assert.match(error, UNCERTAIN);
      assert.notEqual(files[0], pathname);
      const rows = (await db.query('SELECT blob_pathname FROM flyer')).rows;
      assert.equal(rows.length, committed ? 1 : 0);
      if (committed) assert.equal(rows[0].blob_pathname, files[0]);
      assert.deepEqual(blob.privado.json(SNAPSHOT), previous);
      const result = await purge(deps, NOW + RETENTION.orphanFiles + 1);
      assert.deepEqual(result.errors, []);
      assert.equal(blob.publico.has(files[0]), committed);
      assert.equal(result.orphanFlyers, committed ? 0 : 1);
      if (committed) {
        await publishSnapshot(deps);
        assert.ok(blob.privado.json(SNAPSHOT).pdf.url.endsWith(files[0]));
        assert.deepEqual(blob.publico.files.get(files[0]).body, PDF);
      }
    });
  }
}
