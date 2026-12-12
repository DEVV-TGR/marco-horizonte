// Validação partilhada pelos formulários, pela newsletter e pela fila de e-mails.
// Referência histórica ao backend removido: Porta de field() e email_address() de backend/communications.py, com as mesmas mensagens.

export class CommunicationError extends Error {
  constructor(message, { retryAfter } = {}) {
    super(message);
    this.name = 'CommunicationError';
    this.retryAfter = retryAfter;
  }
}

export const CHECK_FIELDS = 'Verifique os campos do formulário.';

/** Comprimento contado por carácter (code point), como o len() do Python. */
export const length = value => [...value].length;
// Caracteres de controlo, exceto \t e \n (o Python aceita só esses dois).
const CONTROL = /[\x00-\x08\x0b-\x1f]/;

/** Campo de texto: string bem formada, até `maximum` caracteres, sem controlo; devolve-o sem espaços nas pontas. */
export function field(data, key, maximum, required = true) {
  const value = Object.hasOwn(data, key) ? data[key] : '';
  if (typeof value !== 'string' || !value.isWellFormed() || length(value) > maximum || CONTROL.test(value)) throw new CommunicationError(CHECK_FIELDS);
  const trimmed = value.trim();
  if (required && !trimmed) throw new CommunicationError('Preencha todos os campos obrigatórios.');
  return trimmed;
}

const EMAIL = /^[^\s<>@,;\x00-\x1f]+@[^\s<>@,;\x00-\x1f]+\.[^\s<>@,;\x00-\x1f]+$/;

/** Endereço de e-mail válido, em minúsculas. */
export function emailAddress(value) {
  if (typeof value !== 'string' || length(value) > 254 || !EMAIL.test(value)) throw new CommunicationError('Indique um endereço de e-mail válido.');
  return value.trim().toLowerCase();
}
