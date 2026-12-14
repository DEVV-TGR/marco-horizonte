// Funções puras do script de contas: validação do e-mail e construção do SQL. Não ligam a base nenhuma.

export { MIN_PASSWORD_LENGTH, validateNewPassword } from '../server/auth.js';

const EMAIL = /^[^\s@'"\\;<>(),:]+@[^\s@'"\\;<>(),:]+\.[^\s@'"\\;<>(),:]+$/;
/** E-mail normalizado (minúsculas, sem espaços nas pontas) ou lança Error com mensagem em português. */
export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) throw new Error('E-mail inválido.');
  return email;
}

/** Literal SQL de texto: aspas simples duplicadas. Recusa NUL e carateres de controlo. */
export function sqlString(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Valor inválido para SQL.');
  return `'${value.replaceAll("'", "''")}'`;
}

export function addAccountSql(email, passwordHash) {
  return `INSERT INTO accounts (email, password_hash, active) VALUES (${sqlString(normalizeEmail(email))}, ${sqlString(passwordHash)}, true) ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = true, updated_at = now();`;
}

export function deactivateAccountSql(email) {
  return `UPDATE accounts SET active = false, updated_at = now() WHERE email = ${sqlString(normalizeEmail(email))};`;
}
