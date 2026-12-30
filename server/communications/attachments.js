import { randomBytes } from 'node:crypto';
import { hasPdfEnd } from '../content/validate.js';
import { CommunicationError } from './fields.js';

export const ATTACHMENT_PREFIX = 'newsletter/anexos/';
export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const CAMPAIGN_MULTIPART_LIMIT = MAX_ATTACHMENT_BYTES + 128 * 1024;
const ID = /^[0-9a-f]{32}$/;
const accepted = new Map([
  ['pdf', { type: 'application/pdf', header: Buffer.from('%PDF-') }],
  ['png', { type: 'image/png', header: Buffer.from('89504e470d0a1a0a', 'hex') }],
  ['jpg', { type: 'image/jpeg', header: Buffer.from('ffd8ff', 'hex') }],
  ['jpeg', { type: 'image/jpeg', header: Buffer.from('ffd8ff', 'hex') }]
]);

export async function inspectAttachments(files) {
  if (files.length > MAX_ATTACHMENTS) throw new CommunicationError('Pode juntar até 3 anexos.');
  if (files.some(file => !(file instanceof File) || !file.size)
    || files.reduce((total, file) => total + file.size, 0) > MAX_ATTACHMENT_BYTES) {
    throw new CommunicationError('Os anexos devem ter até 2 MB no total.');
  }
  return Promise.all(files.map(async file => {
    const filename = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim();
    const format = accepted.get(filename.split('.').at(-1)?.toLowerCase());
    const content = Buffer.from(await file.arrayBuffer());
    if (!format || filename.length > 150 || !content.subarray(0, format.header.length).equals(format.header)
      || (file.type && file.type !== 'application/octet-stream' && file.type !== format.type)) {
      throw new CommunicationError('Escolha ficheiros PDF, PNG ou JPG válidos, com nomes até 150 caracteres.');
    }
    // O mesmo critério do currículo e do folheto: um PDF cortado não chega aos subscritores.
    if (format.type === 'application/pdf' && !hasPdfEnd(content)) {
      throw new CommunicationError('Não foi possível ler um dos PDF. Guarde-o novamente em PDF e tente outra vez.');
    }
    const id = randomBytes(16).toString('hex');
    return { id, filename, contentType: format.type, size: content.length, content };
  }));
}

export function selectAttachments(existing, keep, added) {
  if (keep === undefined) keep = existing.map(file => file.id);
  if (!Array.isArray(keep) || keep.length > MAX_ATTACHMENTS || new Set(keep).size !== keep.length
    || keep.some(id => typeof id !== 'string' || !ID.test(id) || !existing.some(file => file.id === id))) {
    throw new CommunicationError('A lista de anexos mudou. Abra novamente o rascunho.');
  }
  const combined = [...existing.filter(file => keep.includes(file.id)), ...added];
  if (combined.length > MAX_ATTACHMENTS || combined.reduce((total, file) => total + file.size, 0) > MAX_ATTACHMENT_BYTES) {
    throw new CommunicationError('Pode juntar até 3 anexos, com 2 MB no total.');
  }
  return combined.map(({ content, ...metadata }) => metadata);
}

export async function writeAttachments(store, files) {
  for (const { id, content, contentType } of files) {
    await store.put(ATTACHMENT_PREFIX + id, content, { contentType, allowOverwrite: false });
  }
}

export async function loadAttachments(store, files) {
  return Promise.all(files.map(async ({ id, filename, contentType, size }) => {
    if (!ID.test(id)) throw new Error('Anexo inválido.');
    const file = await store.get(ATTACHMENT_PREFIX + id);
    if (!file) throw new Error('Anexo indisponível.');
    if (file.size !== size) {
      await file.stream.cancel().catch(() => {});
      throw new Error('Anexo inválido.');
    }
    const content = Buffer.from(await new Response(file.stream).arrayBuffer());
    if (content.length !== size) throw new Error('Anexo incompleto.');
    return { filename, contentType, content };
  }));
}
