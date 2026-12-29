// Validação das lojas e do folheto: porta de validate_store, validate_stores, validate_slots e validate_flyer
// Referência histórica ao backend removido: (backend/content.py). As mensagens são exatamente as do Python, porque o painel mostra-as ao utilizador.

export class ContentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ContentError';
  }
}

const STORE_JSON_LIMIT = 32 * 1024;
export const MAX_PDF_BYTES = 30 * 1024 * 1024;
export const MAX_PDF_PAGES = 40;
const PERMITTED_EXTRA = ['confirmada', 'coordenadasFonte', 'verificadoEm', 'notaDados', 'moradaPendente'];
const PHOTO_FIELDS = new Set(['src', 'alt', 'legenda', 'srcset', 'sizes', 'width', 'height', 'recorte']);
// Espaços segundo o str.isspace() do Python (o \s do JavaScript inclui ﻿ e não inclui \x85 nem \x1c-\x1f).
const PY_SPACE = '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const ONLY_SPACE = new RegExp(`^[${PY_SPACE}]*$`);
const EDGE_SPACE = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g');
const SRCSET_PART = new RegExp(`^assets/[A-Za-z0-9_./-]+[${PY_SPACE}]+[1-9][0-9]*w$`);
const HOUR = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const keys = object => Object.keys(object);
const sameKeys = (object, expected) => keys(object).length === expected.length && expected.every(key => has(object, key));
const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/** O mesmo que text() do Python: texto, até `maximum` caracteres (pontos de código), sem controlos exceto \n \r \t. */
function text(value, label, maximum, required = false) {
  if (typeof value !== 'string' || [...value].length > maximum || (required && ONLY_SPACE.test(value))
    // eslint-disable-next-line no-control-regex
    || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) || !value.isWellFormed()) {
    throw new ContentError(`Verifique ${label}.`);
  }
  return value;
}

/** Data ISO AAAA-MM-DD real (ano 1 a 9999), como date.fromisoformat(dia).isoformat() == dia no Python. */
function isIsoDate(value) {
  const found = typeof value === 'string' && ISO_DATE.exec(value);
  if (!found) return false;
  const [year, month, day] = found.slice(1).map(Number);
  if (year < 1) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Tamanho em bytes do json.dumps(..., ensure_ascii=False) do Python, que separa com ', ' e ': '. */
function pythonJsonBytes(value) {
  const encode = item => {
    if (Array.isArray(item)) return `[${item.map(encode).join(', ')}]`;
    if (isObject(item)) return `{${keys(item).map(key => `${JSON.stringify(key)}: ${encode(item[key])}`).join(', ')}}`;
    return JSON.stringify(item);
  };
  const encoded = encode(value);
  if (!encoded.isWellFormed()) throw new ContentError('Os dados da loja não são válidos.');
  return Buffer.byteLength(encoded, 'utf8');
}

/** Períodos de um dia: null (desconhecido), [] (fechado) ou até 24 pares [abertura, fecho]; aceita passar a meia-noite. */
export function validateSlots(slots) {
  if (slots === null || slots === undefined) return;
  if (!Array.isArray(slots) || slots.length > 24) throw new ContentError('Verifique os períodos do horário.');
  const intervals = [];
  for (const slot of slots) {
    if (!Array.isArray(slot) || slot.length !== 2 || slot.some(part => typeof part !== 'string' || !HOUR.test(part))) {
      throw new ContentError('Verifique os períodos do horário.');
    }
    let [start, end] = slot.map(part => Number(part.slice(0, 2)) * 60 + Number(part.slice(3)));
    if (start === end) throw new ContentError('A abertura e o fecho devem ter horas diferentes.');
    if (end < start) end += 24 * 60;
    for (const [previousStart, previousEnd] of intervals) {
      if ([-1440, 0, 1440].some(offset => start < previousEnd + offset && end > previousStart + offset)) {
        throw new ContentError('Os períodos do horário não podem sobrepor-se.');
      }
    }
    intervals.push([start, end]);
  }
}

function validatePhotos(photos) {
  if (!Array.isArray(photos) || photos.length > 40) throw new ContentError('Verifique as fotografias da loja.');
  for (const photo of photos) {
    if (!isObject(photo)) throw new ContentError('Verifique as fotografias da loja.');
    const source = text(photo.src, 'o caminho da fotografia', 500, true);
    if (!source.startsWith('assets/') || source.split('/').includes('..') || /[\\:?#]/.test(source)) {
      throw new ContentError('As fotografias devem usar os recursos públicos locais.');
    }
    text(photo.alt, 'a descrição da fotografia', 600);
    if (keys(photo).some(key => !PHOTO_FIELDS.has(key))) throw new ContentError('A fotografia contém campos não previstos.');
    for (const field of ['legenda', 'sizes', 'recorte']) {
      if (has(photo, field)) text(photo[field], 'os dados da fotografia', 600);
    }
    for (const field of ['width', 'height']) {
      if (has(photo, field) && !(Number.isInteger(photo[field]) && photo[field] >= 1 && photo[field] <= 20000)) {
        throw new ContentError('Verifique as dimensões da fotografia.');
      }
    }
    if (has(photo, 'srcset')) {
      text(photo.srcset, 'as variantes da fotografia', 3000);
      if (photo.srcset.split(',').some(part => !SRCSET_PART.test(part.replace(EDGE_SPACE, '')) || part.split('/').includes('..'))) {
        throw new ContentError('As variantes da fotografia devem usar recursos locais.');
      }
    }
  }
}

/**
 * Valida uma loja enviada pelo painel e devolve-a fundida com a base.
 * @param {unknown} value
 * @param {Map<string, object>} storesById lojas da base (conteudo/base/lojas.json) por id
 * @param {Set<string>} serviceIds ids de config.servicosCatalogo
 */
export function validateStore(value, storesById, serviceIds) {
  if (!isObject(value) || typeof value.id !== 'string' || !storesById.has(value.id)) throw new ContentError('A loja indicada não existe.');
  const base = storesById.get(value.id);
  const permitted = new Set([...keys(base), ...PERMITTED_EXTRA]);
  if (keys(value).some(key => !permitted.has(key))) throw new ContentError('A loja contém campos não previstos.');
  for (const [field, maximum, required] of [['nome', 100, true], ['morada', 240, true], ['descricao', 600, false], ['telefone', 30, false], ['email', 150, false]]) {
    text(value[field], field, maximum, required);
  }
  const coords = value.coordenadas;
  if (!isObject(coords) || !sameKeys(coords, ['lat', 'lng'])) throw new ContentError('Verifique as coordenadas da loja.');
  for (const [field, maximum] of [['lat', 90], ['lng', 180]]) {
    if (!isNumber(coords[field]) || Math.abs(coords[field]) > maximum) throw new ContentError('Verifique as coordenadas da loja.');
  }
  const services = value.servicos;
  if (!Array.isArray(services) || services.length > 30 || services.some(item => typeof item !== 'string' || !serviceIds.has(item))) {
    throw new ContentError('Verifique os serviços da loja.');
  }
  validatePhotos(value.fotos);

  const baseSchedule = base.horario;
  const schedule = value.horario;
  if (isObject(schedule) && (keys(schedule).some(key => !has(baseSchedule, key)) || (has(schedule, 'fuso') ? schedule.fuso : 'Europe/Lisbon') !== 'Europe/Lisbon')) {
    throw new ContentError('Verifique os dados do horário.');
  }
  const week = isObject(schedule) ? schedule.semana : undefined;
  if (!isObject(week) || !sameKeys(week, ['0', '1', '2', '3', '4', '5', '6'])) throw new ContentError('Preencha os sete dias do horário.');
  for (const slots of Object.values(week)) validateSlots(slots);
  const exceptions = has(schedule, 'excecoes') ? schedule.excecoes : (has(baseSchedule, 'excecoes') ? baseSchedule.excecoes : {});
  if (!isObject(exceptions) || keys(exceptions).length > 366) throw new ContentError('Verifique as exceções ao horário.');
  for (const [day, slots] of Object.entries(exceptions)) {
    if (!isIsoDate(day)) throw new ContentError('Use datas ISO válidas nas exceções ao horário.');
    validateSlots(slots);
  }
  const holidays = has(schedule, 'feriadosConfirmados') ? schedule.feriadosConfirmados : (has(baseSchedule, 'feriadosConfirmados') ? baseSchedule.feriadosConfirmados : false);
  if (typeof holidays !== 'boolean') throw new ContentError('Verifique a confirmação dos horários de feriado.');

  // A identidade e as ligações imutáveis vêm sempre da base.
  for (const field of ['coordenadasFonte', 'notaDados', 'servicosIntro', 'moradaPendente']) {
    if (has(value, field)) text(value[field], field, 2000);
  }
  if (has(value, 'confirmada') && typeof value.confirmada !== 'boolean') throw new ContentError('Verifique a confirmação dos dados da loja.');
  if (has(value, 'verificadoEm') && !isIsoDate(value.verificadoEm)) throw new ContentError('Verifique a data de revisão da loja.');
  for (const field of ['mapsUrl', 'mapsPesquisa']) {
    if (has(value, field)) {
      text(value[field], 'a ligação do mapa', 3000);
      if (!value[field].startsWith('https://www.google.com/maps/')) throw new ContentError('Use a ligação do mapa da loja.');
    }
  }
  const result = {
    ...base, ...value, id: base.id, slug: base.slug, fontes: base.fontes ?? [],
    horario: { ...baseSchedule, ...schedule, semana: week, excecoes: exceptions }
  };
  if (pythonJsonBytes(result) > STORE_JSON_LIMIT) throw new ContentError('Os dados da loja excedem o limite permitido.');
  return result;
}

/** Lista de lojas: no máximo tantas como na base, sem repetidas. */
export function validateStores(values, storesById, serviceIds) {
  if (!Array.isArray(values) || values.length > storesById.size) throw new ContentError('Verifique a lista de lojas.');
  const stores = values.map(value => validateStore(value, storesById, serviceIds));
  if (new Set(stores.map(store => store.id)).size !== stores.length) throw new ContentError('A lista contém lojas repetidas.');
  return stores;
}

/**
 * Metadados do folheto enviados pelo painel (a parte de validate_flyer que não depende do PDF).
 * Devolve { titulo, inicio, fim, nomeFicheiro, paginas }, com o nome do ficheiro reduzido ao nome base.
 */
export function validateFlyerMetadata(value) {
  if (!isObject(value)) throw new ContentError('Verifique os dados do folheto.');
  const titulo = text(value.titulo, 'o título do folheto', 150, true);
  const original = text(has(value, 'nomeFicheiro') ? value.nomeFicheiro : 'folheto.pdf', 'o nome do ficheiro', 200, true);
  const nomeFicheiro = original.replaceAll('\\', '/').split('/').pop();
  if (!nomeFicheiro.toLowerCase().endsWith('.pdf')) throw new ContentError('O folheto deve ser um ficheiro PDF.');
  if (!isIsoDate(value.inicio) || !isIsoDate(value.fim)) throw new ContentError('Verifique a validade do folheto.');
  if (value.fim < value.inicio) throw new ContentError('O fim da validade deve ser posterior ao início.');
  const paginas = value.paginas;
  if (!Number.isInteger(paginas) || paginas < 1 || paginas > MAX_PDF_PAGES) throw new ContentError(`O folheto admite até ${MAX_PDF_PAGES} páginas.`);
  return { titulo, inicio: value.inicio, fim: value.fim, nomeFicheiro, paginas };
}

// Os mesmos padrões do Python (regex sobre bytes): latin1 mapeia cada byte num carácter, e \b só vê [A-Za-z0-9_].
const ACTIVE_PDF = /\/(?:JavaScript|JS|Launch|EmbeddedFiles|RichMedia|OpenAction|AA)\b/;
const PAGE_OBJECT = /\/Type[ \t\n\r\f\v]*\/Page\b/g;

/**
 * O ficheiro acaba como um PDF: `%%EOF` nos últimos 2048 bytes (pode haver bytes a mais depois). Apanha ficheiros
 * cortados ou só com o cabeçalho; não garante que o PDF abra. Partilhado com o currículo das candidaturas.
 * @param {Buffer} bytes
 */
export const hasPdfEnd = bytes => bytes.subarray(-2048).includes('%%EOF');

/**
 * Inspeção do PDF (a parte de validate_flyer sobre os bytes). Recusa ações ativas comuns; não é um antivírus.
 * @param {Buffer} bytes
 */
export function inspectPdf(bytes) {
  if (bytes.length > MAX_PDF_BYTES) throw new ContentError('O folheto admite PDF até 30 MB.');
  const pdf = bytes.toString('latin1');
  if (!pdf || !pdf.startsWith('%PDF-') || !hasPdfEnd(bytes)) throw new ContentError('O ficheiro PDF não é válido.');
  if (ACTIVE_PDF.test(pdf)) throw new ContentError('Use um PDF sem scripts, anexos ou ações automáticas.');
  if ((pdf.match(PAGE_OBJECT) ?? []).length > MAX_PDF_PAGES) throw new ContentError(`O folheto admite até ${MAX_PDF_PAGES} páginas.`);
}
