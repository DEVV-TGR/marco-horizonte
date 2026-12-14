
export const PDF_VERSION = '4.10.38';
export const PDF_MODULE = new URL('../assets/vendor/pdfjs/pdf.min.mjs', import.meta.url).href;
export const PDF_WORKER = new URL('../assets/vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
let pdfRequest;

/** All PDF surfaces share the same local library and worker. Failed loads can retry. */
export function pdfLibrary() {
  const existing = globalThis.window?.pdfjsLib;
  if (typeof existing?.getDocument === 'function' && (!existing.version || existing.version === PDF_VERSION)) {
    if (existing.GlobalWorkerOptions) existing.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return Promise.resolve(existing);
  }
  pdfRequest ||= import(PDF_MODULE).then(library => {
    library.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return library;
  }).catch(error => { pdfRequest = null; throw error; });
  return pdfRequest;
}

export function quietDestroy(resource) {
  if (!resource?.destroy) return;
  try { Promise.resolve(resource.destroy()).catch(() => {}); } catch { /* Already disposed. */ }
}

export async function validatePDF(file, signal) {
  if (!(file instanceof Blob) || file.size === 0) throw new Error('Este ficheiro está vazio.');
  if (file.size > 30 * 1024 * 1024) throw new Error('O PDF excede o limite de 30 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-')) throw new Error('Escolha um ficheiro PDF válido.');
  signal?.throwIfAborted();
  const library = await pdfLibrary();
  signal?.throwIfAborted();
  const task = library.getDocument({ data: bytes, isEvalSupported: false });
  let pdf;
  const abort = () => quietDestroy(task);
  signal?.addEventListener('abort', abort, { once: true });
  task.onPassword = abort;
  try {
    pdf = await task.promise;
    signal?.throwIfAborted();
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 40) throw new Error('O PDF deve ter, no máximo, 40 páginas.');
    return pdf.numPages;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.message?.includes('40 páginas')) throw error;
    throw new Error('Não foi possível ler o PDF. Escolha um ficheiro válido e sem palavra-passe.');
  } finally {
    signal?.removeEventListener('abort', abort);
    quietDestroy(pdf || task);
  }
}
