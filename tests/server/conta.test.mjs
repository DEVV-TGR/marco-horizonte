import assert from 'node:assert/strict';
import test from 'node:test';
import { addAccountSql, deactivateAccountSql, normalizeEmail, sqlString, validateNewPassword } from '../../scripts/conta-sql.mjs';

const HASH = 'pbkdf2_sha256$600000$aa$bb';

test('normalizeEmail põe em minúsculas e recusa e-mails inválidos', () => {
  assert.equal(normalizeEmail('  Ana@MH.pt '), 'ana@mh.pt');
  for (const bad of ['', 'sem-arroba', 'a@b', "o'brien@mh.pt", 'a b@mh.pt', 'a\\b@mh.pt', 'a@mh.pt; DROP TABLE accounts', undefined]) {
    assert.throws(() => normalizeEmail(bad), /E-mail inválido/, String(bad));
  }
});

test('sqlString duplica aspas e recusa carateres de controlo', () => {
  assert.equal(sqlString("a'b"), "'a''b'");
  assert.equal(sqlString("''"), "''''''");
  assert.throws(() => sqlString('a\u0000b'));
  assert.throws(() => sqlString('a\nb'));
});

test('adicionar imprime o INSERT … ON CONFLICT exato', () => {
  assert.equal(addAccountSql('Ana@mh.pt', HASH),
    "INSERT INTO accounts (email, password_hash, active) VALUES ('ana@mh.pt', 'pbkdf2_sha256$600000$aa$bb', true) ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = true, updated_at = now();");
});

test('desativar imprime o UPDATE exato', () => {
  assert.equal(deactivateAccountSql('ANA@mh.pt'), "UPDATE accounts SET active = false, updated_at = now() WHERE email = 'ana@mh.pt';");
});

test('validateNewPassword: 12 a 512 caracteres contados como no Python (pontos de código)', () => {
  assert.throws(() => validateNewPassword('a'.repeat(11)), /entre 12 e 512/);
  assert.doesNotThrow(() => validateNewPassword('a'.repeat(12)));
  assert.doesNotThrow(() => validateNewPassword('a'.repeat(512)));
  assert.throws(() => validateNewPassword('a'.repeat(513)), /entre 12 e 512/);
  // 300 emojis: 600 unidades UTF-16, mas 300 caracteres para o Python. Aceite.
  assert.doesNotThrow(() => validateNewPassword('😀'.repeat(300)));
  assert.throws(() => validateNewPassword('😀'.repeat(513)), /entre 12 e 512/);
  assert.throws(() => validateNewPassword(`${'a'.repeat(12)}\uD800`), /inválida/);
});
