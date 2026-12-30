import { esc as e } from './utils.js';
import { api } from './forms.js';
// `flyer: null` = ainda por escolher: a ligação só vem marcada quando há um folheto em vigor.
const emptyDraft = () => ({ subject: '', body: '', flyer: null, attachments: [], files: [] });
let draft = emptyDraft(), activeDraftId;
// O rascunho tal como ficou gravado (ou vazio): serve para saber se há alterações por guardar.
let savedDraft = emptyDraft();
const hasUnsavedChanges = value => value.subject !== savedDraft.subject || value.body !== savedDraft.body
  || value.files.length > 0 || value.attachments.map(file => file.id).join() !== savedDraft.attachments.map(file => file.id).join()
  // Sem escolha gravada, a caixa do folheto segue o folheto em vigor: isso não é uma alteração.
  || (savedDraft.flyer !== null && value.flyer !== savedDraft.flyer);
const copyDraft = value => ({ ...value, attachments: [...value.attachments], files: [] });
const UNSAVED = 'Tem alterações por guardar na mensagem. Carregue em «Guardar rascunho» antes de enviar, ou em «Novo rascunho» para as descartar.';
// Uma gravação de cada vez. Até chegar a resposta, nada pode trocar o rascunho do editor nem redesenhar a secção:
// a resposta diz respeito ao rascunho enviado. `editor` é a secção desenhada mais recente, que pode já não ser a
// que iniciou a gravação (quem sai da Newsletter e volta recebe um contentor novo).
let saving = false, editor;
function lockEditor(container, locked) {
  const controls = [...container.querySelectorAll('[data-edit],[data-test],[data-send],[data-refresh]'), ...(container.querySelector('[data-campaign-form]')?.querySelectorAll('button,input,textarea') ?? [])];
  controls.forEach(control => { control.disabled = locked; });
}
const attachmentItems = draft => [...draft.attachments, ...draft.files.map(file => ({ filename: file.name, size: file.size }))];
const labels = { new: 'Por ler', handled: 'Tratado', active: 'Confirmado', pending: 'Por confirmar', unsubscribed: 'Cancelado', local: 'Teste local', queued: 'Em fila', sending: 'A enviar', sent: 'Entregue ao servidor de e-mail', failed: 'Falhou', uncertain: 'Entrega por confirmar', cancelled: 'Cancelado', draft: 'Rascunho' };
const date = value => new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' }).format(new Date(value * 1000));
const badge = state => `<span class="comms-badge state-${e(state)}">${e(labels[state] || state)}</span>`;
async function load() {
  const response = await fetch('/api/communications', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15000) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Não foi possível carregar as comunicações.');
  return value;
}
function notice(container, message, error = false) {
  const node = container.querySelector('[data-comms-feedback]');
  if (node) { node.textContent = message; node.classList.toggle('is-error', error); node.focus(); }
}
function confirmation(container, message, onConfirm) {
  const dialog = document.createElement('dialog'); dialog.className = 'comms-dialog'; dialog.setAttribute('aria-labelledby', 'comms-confirm-title');
  dialog.innerHTML = `<h2 id="comms-confirm-title">Confirme a ação</h2><p>${e(message)}</p><div class="comms-actions"><button type="button" class="pbtn secondary" data-cancel>Voltar</button><button type="button" class="pbtn" data-confirm>Confirmar</button></div>`;
  container.append(dialog); dialog.showModal();
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-confirm]').onclick = async event => {
    event.currentTarget.disabled = true;
    try { await onConfirm(); dialog.close(); }
    catch (error) { dialog.close(); notice(container, error.message, true); }
  };
}
/**
 * Desenha a secção. `view` vem de uma atualização: o separador aberto e onde pôr o foco a seguir
 * ({ selector, open } para um elemento, ou { message } para a mensagem de estado), para quem usa o
 * teclado continuar no mesmo sítio depois de a lista ser desenhada de novo.
 */
export async function renderCommunications(container, mode, stores, view = {}) {
  container.innerHTML = '<p class="comms-loading" role="status">A carregar as comunicações…</p>';
  let data;
  try { data = await load(); }
  catch (error) { if (container.isConnected) container.innerHTML = `<p class="comms-feedback is-error" role="alert">${e(error.message)}</p><button class="pbtn secondary" data-comms-reload>Tentar novamente</button>`; const reload = container.querySelector('[data-comms-reload]'); reload?.addEventListener('click', () => renderCommunications(container, mode, stores, { ...view, focus: { selector: '[data-comms-reload]' } })); if (view.focus) reload?.focus(); return; }
  if (!container.isConnected) return;
  let tab = view.tab || 'message';
  const refresh = focus => renderCommunications(container, mode, stores, { tab, focus });
  const storeNames = ids => JSON.parse(ids).map(id => stores.find(s => s.id === id)?.nome || id).join(', ') || 'Empresa / todas as lojas';
  const counts = data.counts;
  const pendingMessages = data.submissions.filter(s => s.kind === 'message' && s.status === 'new').length;
  const pendingCareers = data.submissions.filter(s => s.kind === 'career' && s.status === 'new').length;
  const stats = mode === 'newsletter' ? [['Subscritores confirmados', counts.active || 0], ['Inscrições por confirmar', counts.pending || 0]] : [['Mensagens por ler', pendingMessages], ['Novas candidaturas', pendingCareers]];
  const header = `<div class="comms-top"><div><p>${data.config.testMode ? 'Modo de teste: os e-mails ficam na caixa de saída local.' : 'Envios em segundo plano. Consulte o estado na caixa de saída.'}</p></div><button type="button" class="pbtn secondary" data-refresh>Atualizar</button></div><div class="comms-stats">${stats.map(([label, count]) => `<div><span>${label}</span><strong>${count}</strong></div>`).join('')}</div><p class="comms-feedback" data-comms-feedback role="status" tabindex="-1"></p>`;
  container.innerHTML = header + (mode === 'newsletter' ? newsletter(data) : inbox(data));
  container.querySelector('[data-refresh]').onclick = () => refresh({ selector: '[data-refresh]' });
  if (mode === 'newsletter') wireNewsletter(container, data, refresh);
  else {
    const list = container.querySelector('[data-submission-list]');
    const display = kind => {
      const rows = data.submissions.filter(s => s.kind === kind);
      list.innerHTML = rows.length ? rows.map(row => `<article class="comms-message"><details><summary><span class="comms-message-mark" aria-hidden="true">${row.kind === 'career' ? 'CV' : '↗'}</span><span><b>${e(row.name)}</b><small>${e(row.category)} · ${e(storeNames(row.stores))}</small><small>${date(row.created)}</small></span>${badge(row.status)}</summary><div class="comms-message-body"><dl><div><dt>E-mail</dt><dd><a href="mailto:${e(row.email)}">${e(row.email)}</a></dd></div><div><dt>Telefone</dt><dd>${e(row.phone || 'Não indicado')}</dd></div><div><dt>Lojas</dt><dd>${e(storeNames(row.stores))}</dd></div></dl><p class="message-text">${e(row.message || 'Sem mensagem adicional.')}</p><div class="comms-actions">${row.filename ? `<a class="pbtn secondary" href="/api/communications/cv/${e(row.id)}" download>Descarregar currículo ↓</a>` : ''}<button class="pbtn secondary" data-handle="${e(row.id)}" data-status="${row.status === 'new' ? 'handled' : 'new'}">${row.status === 'new' ? 'Marcar como tratado' : 'Marcar como não lida'}</button><button class="comms-delete" data-delete="${e(row.id)}">Eliminar pedido</button></div></div></details></article>`).join('') : `<div class="comms-empty"><span aria-hidden="true">${kind === 'career' ? 'CV' : '↗'}</span><h3>${kind === 'career' ? 'Sem candidaturas' : 'Sem mensagens'}</h3><p>${kind === 'career' ? 'As novas candidaturas aparecerão aqui.' : 'Os novos pedidos aparecerão aqui.'}</p></div>`;
      list.querySelectorAll('[data-handle]').forEach(button => button.onclick = async () => { button.disabled = true; try { await api('/api/communications/status', { id: button.dataset.handle, status: button.dataset.status }); await refresh({ selector: `[data-handle="${button.dataset.handle}"]`, open: true }); } catch (error) { button.disabled = false; notice(container, error.message, true); } });
      list.querySelectorAll('[data-delete]').forEach(button => button.onclick = () => confirmation(container, 'Eliminar este pedido, o currículo e as cópias na caixa de saída? Esta ação não elimina e-mails já recebidos noutra aplicação.', async () => { await api('/api/communications/delete', { id: button.dataset.delete }); await refresh({ message: 'Pedido eliminado.' }); }));
    };
    const tabs = container.querySelectorAll('[data-inbox-tab]');
    const select = kind => { tab = kind; tabs.forEach(button => { button.classList.toggle('active', button.dataset.inboxTab === kind); button.setAttribute('aria-pressed', String(button.dataset.inboxTab === kind)); }); display(kind); };
    tabs.forEach(button => button.onclick = () => select(button.dataset.inboxTab));
    select(tab);
  }
  wireOutbox(container, data, refresh);
  if (view.focus?.message) notice(container, view.focus.message);
  else if (view.focus?.selector) {
    const target = container.querySelector(view.focus.selector) || container.querySelector('[data-refresh]');
    if (view.focus.open) { const details = target.closest('details'); if (details) details.open = true; }
    target.focus();
  }
}
function inbox(data) {
  return `<section class="pcard comms-inbox"><div class="comms-tabs" aria-label="Tipo de pedidos"><button type="button" class="active" data-inbox-tab="message" aria-pressed="true">Mensagens <small>${data.submissions.filter(s => s.kind === 'message').length}</small></button><button type="button" data-inbox-tab="career" aria-pressed="false">Candidaturas <small>${data.submissions.filter(s => s.kind === 'career').length}</small></button></div><div data-submission-list></div><p class="comms-retention">Mostram-se os 200 pedidos mais recentes. Os pedidos e currículos são eliminados do servidor após 180 dias. A equipa deve aplicar os mesmos prazos às cópias recebidas por e-mail.</p></section>${outbox(data)}`;
}
function newsletter(data) {
  return `<div class="comms-newsletter-grid"><section class="pcard comms-compose"><h2>Nova campanha</h2><p>Envio apenas para inscrições confirmadas. Cada mensagem inclui uma ligação para cancelar.</p><form data-campaign-form><label>Assunto<input name="subject" maxlength="160" placeholder="As novidades desta semana chegaram" value="${e(draft.subject)}" required></label><label>Mensagem<textarea name="body" rows="8" maxlength="12000" placeholder="Conte aos seus clientes o que há de novo…" required>${e(draft.body)}</textarea></label><label class="comms-check"><input name="flyer" type="checkbox" ${(draft.flyer ?? data.flyerActive) ? 'checked' : ''}>Incluir ligação para o folheto no site</label><label>Anexos<input name="attachments" type="file" accept=".pdf,.png,.jpg,.jpeg" multiple aria-describedby="attachment-limit"></label><p class="comms-retention" id="attachment-limit">Até 3 ficheiros PDF, PNG ou JPG. Máximo de 2 MB no total.</p><ul data-attachment-list></ul><div class="comms-actions"><button class="pbtn" type="submit">Guardar rascunho</button><button class="pbtn secondary" type="button" data-preview>Pré-visualizar</button><button class="pbtn secondary" type="button" data-new>Novo rascunho</button></div><p class="comms-retention">Depois de guardar, pode enviar um teste ou lançar a campanha.</p></form></section><aside class="pcard comms-subscribers"><h2>Subscritores</h2><p>O consentimento é registado com a data, versão do texto e confirmação por e-mail.</p><div class="subscriber-list">${data.subscribers.length ? data.subscribers.map(s => `<div><span><b>${e(s.email)}</b><small>${date(s.confirmed || s.created)}</small></span>${badge(s.status)}</div>`).join('') : '<div class="comms-empty"><h3>Sem subscritores</h3><p>A inscrição fica pendente até ser confirmada por e-mail.</p></div>'}</div><p class="comms-retention">Até 200 registos recentes. Confirmações válidas por 24 horas. Pendentes eliminados após 48 horas; cancelados após 90 dias.</p></aside></div><section class="pcard comms-campaigns"><h2>Campanhas</h2>${data.campaigns.length ? data.campaigns.map(c => `<article><div><h3>${e(c.subject)}</h3><p>${date(c.created)} · ${c.flyer ? 'Com ligação ao folheto' : 'Novidades'}</p>${badge(c.state)}</div><div class="comms-actions">${c.state === 'draft' ? `<button class="pbtn secondary" data-edit="${e(c.id)}">Editar</button>` : ''}<button class="pbtn secondary" data-test="${e(c.id)}">Enviar teste</button>${c.state === 'draft' ? `<button class="pbtn" data-send="${e(c.id)}">${data.config.testMode ? 'Simular envio' : 'Enviar campanha'}</button>` : ''}</div></article>`).join('') : '<p class="comms-empty-inline">Ainda não há campanhas. Prepare a primeira mensagem acima.</p>'}</section>${outbox(data)}`;
}
function outbox(data) {
  return `<details class="pcard comms-outbox"><summary><span>Caixa de saída</span><small>${data.mail.length} envios</small></summary><div class="comms-outbox-content"><p>${data.config.testMode ? 'Abra a pré-visualização para testar as ligações de confirmação e cancelamento. Também pode descarregar a mensagem .eml.' : '“Entregue ao servidor de e-mail” confirma que o fornecedor aceitou a mensagem. A receção na caixa de entrada depende do serviço de e-mail.'}</p><div class="outbox-list">${data.mail.length ? data.mail.map(mail => `<article><div><b>${e(mail.subject)}</b><small>${e(mail.recipient)} · ${date(mail.created)}</small>${mail.error ? `<p class="comms-error">${e(mail.error)}</p>` : ''}</div>${badge(mail.state)}<div class="comms-actions">${mail.state === 'local' ? `<button class="pbtn secondary" data-mail-preview="${e(mail.id)}">Ver conteúdo</button><a class="comms-small-link" href="/api/communications/mail/${e(mail.id)}" download>.eml ↓</a>` : mail.state === 'failed' ? `<button class="pbtn secondary" data-retry="${e(mail.id)}">Repetir envio</button>` : ''}</div></article>`).join('') : '<p class="comms-empty-inline">Os próximos envios aparecerão aqui.</p>'}</div><p class="comms-retention">Mostram-se os 100 envios mais recentes. Histórico conservado por 7 dias; mensagens em fila são preservadas. As falhas exigem repetição manual.</p></div></details>`;
}
function wireNewsletter(container, data, refresh) {
  const form = container.querySelector('[data-campaign-form]');
  const read = () => ({ ...draft, subject: form.elements.subject.value, body: form.elements.body.value, flyer: form.elements.flyer.checked });
  form.oninput = () => { draft = read(); };
  const list = form.querySelector('[data-attachment-list]');
  const drawAttachments = () => {
    list.innerHTML = attachmentItems(draft).map((file, index) => `<li>${e(file.filename)} <button type="button" class="comms-small-link" data-remove-file="${index}" aria-label="Retirar ${e(file.filename)}">Retirar</button></li>`).join('');
  };
  if (list) {
    drawAttachments();
    list.onclick = event => {
      const button = event.target.closest('[data-remove-file]');
      if (!button) return;
      const index = Number(button.dataset.removeFile);
      if (index < draft.attachments.length) draft.attachments.splice(index, 1);
      else draft.files.splice(index - draft.attachments.length, 1);
      drawAttachments();
      (list.querySelector('[data-remove-file]') || form.elements.attachments).focus();
    };
    form.elements.attachments.onchange = event => {
      const files = [...event.target.files];
      event.target.value = '';
      const all = [...attachmentItems(draft), ...files];
      if (all.length > 3 || all.some(file => !file.size) || all.reduce((sum, file) => sum + file.size, 0) > 2 * 1024 * 1024) {
        notice(container, 'Pode juntar até 3 anexos, com 2 MB no total.', true);
        return;
      }
      draft.files.push(...files);
      drawAttachments();
    };
  }
  form.querySelector('[data-new]')?.addEventListener('click', () => {
    draft = emptyDraft();
    savedDraft = emptyDraft();
    activeDraftId = null;
    form.elements.subject.value = '';
    form.elements.body.value = '';
    form.elements.flyer.checked = data.flyerActive;
    drawAttachments();
    form.elements.subject.focus();
  });
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving) return;
    const sent = draft = read();
    const { subject, body, flyer, attachments, files } = sent;
    const payload = { subject, body, flyer, keep: attachments.map(file => file.id), ...(activeDraftId ? { id: activeDraftId } : {}) };
    saving = true;
    lockEditor(container, true);
    try {
      let result;
      if (files.length) {
        const multipart = new FormData();
        multipart.set('draft', JSON.stringify(payload));
        files.forEach(file => multipart.append('files', file));
        result = await api('/api/communications/campaign', multipart);
      } else {
        result = await api('/api/communications/campaign', payload);
      }
      activeDraftId = result.id;
      draft = { ...sent, attachments: result.attachments ?? [], files: [] };
      savedDraft = copyDraft(draft);
      saving = false;
      if (!editor.container.isConnected) return;
      await editor.refresh();
      notice(editor.container, 'Rascunho guardado. Pode enviar um teste antes de lançar a campanha.');
    } catch (error) {
      saving = false;
      lockEditor(editor.container, false);
      notice(editor.container, error.message, true);
    }
  };
  container.querySelector('[data-preview]').onclick = () => {
    draft = read(); const dialog = document.createElement('dialog'); dialog.className = 'comms-dialog'; dialog.setAttribute('aria-labelledby', 'comms-preview-title');
    dialog.innerHTML = `<span class="eyebrow">PRÉ-VISUALIZAÇÃO · TEXTO DO E-MAIL</span><h2 id="comms-preview-title">${e(draft.subject || 'O assunto da sua newsletter')}</h2><p class="message-text">${e(draft.body || 'A sua mensagem aparece aqui.')}</p>${draft.flyer ? '<p>Consulte o folheto atualizado: [ligação para o site]</p>' : ''}${attachmentItems(draft).length ? `<p>Anexos</p><ul>${attachmentItems(draft).map(file => `<li>${e(file.filename)}</li>`).join('')}</ul>` : ''}<hr><p class="comms-retention">O envio inclui a identidade do operador e uma ligação pessoal para cancelar a subscrição.</p><button class="pbtn" data-close>Fechar</button>`;
    container.append(dialog); dialog.showModal(); dialog.querySelector('[data-close]').onclick = () => dialog.close(); dialog.onclose = () => dialog.remove();
  };
  container.querySelectorAll('[data-edit]').forEach(button => button.onclick = () => {
    const value = data.campaigns.find(c => c.id === button.dataset.edit); draft = { ...emptyDraft(), subject: value.subject, body: value.body, flyer: !!value.flyer, attachments: value.attachments ?? [] }; activeDraftId = value.id;
    form.elements.subject.value = draft.subject; form.elements.body.value = draft.body; form.elements.flyer.checked = draft.flyer; draft = read(); savedDraft = copyDraft(draft); if (list) drawAttachments(); form.elements.subject.focus(); form.scrollIntoView({ block: 'center' });
  });
  // O envio usa sempre o rascunho gravado: com alterações por guardar, seguiria o texto antigo.
  const blockedByUnsaved = () => {
    if (!hasUnsavedChanges(read())) return false;
    notice(container, UNSAVED, true);
    return true;
  };
  container.querySelectorAll('[data-test]').forEach(button => button.onclick = async () => {
    if (blockedByUnsaved()) return;
    button.disabled = true;
    try { await api('/api/communications/test', { id: button.dataset.test }); await refresh(); notice(container, data.config.testMode ? 'Teste criado na caixa de saída local.' : 'Teste colocado na fila de envio para o endereço configurado.'); }
    catch (error) { notice(container, error.message, true); button.disabled = false; }
  });
  container.querySelectorAll('[data-send]').forEach(button => button.onclick = () => blockedByUnsaved() || confirmation(container, `${data.config.testMode ? 'Simular o envio' : 'Enviar esta campanha'} para ${data.counts.active || 0} ${data.counts.active === 1 ? 'subscritor confirmado' : 'subscritores confirmados'}?`, async () => {
    const result = await api('/api/communications/send', { id: button.dataset.send }); activeDraftId = null; draft = emptyDraft(); savedDraft = emptyDraft(); await refresh(); notice(container, `${result.recipients} ${result.recipients === 1 ? 'mensagem' : 'mensagens'} ${data.config.testMode ? (result.recipients === 1 ? 'criada para teste local' : 'criadas para teste local') : (result.recipients === 1 ? 'colocada na fila de envio' : 'colocadas na fila de envio')}.`);
  }));
  editor = { container, refresh };
  if (saving) { lockEditor(container, true); container.querySelector('[data-comms-feedback]').textContent = 'A guardar o rascunho…'; }
}
function wireOutbox(container, data, refresh) {
  container.querySelectorAll('[data-mail-preview]').forEach(button => button.onclick = async () => {
    button.disabled = true;
    try {
      const response = await fetch(`/api/communications/mail/${button.dataset.mailPreview}?preview=1`, { cache: 'no-store' }); const message = await response.json();
      if (!response.ok) throw new Error(message.error || 'Mensagem indisponível.');
      const dialog = document.createElement('dialog'); dialog.className = 'comms-dialog'; dialog.setAttribute('aria-labelledby', 'comms-mail-title');
      dialog.innerHTML = `<span class="eyebrow">MENSAGEM LOCAL · NÃO ENVIADA</span><h2 id="comms-mail-title">${e(message.subject)}</h2><pre class="message-text"></pre><div class="comms-preview-links"></div><button class="pbtn" data-close>Fechar</button>`;
      dialog.querySelector('pre').textContent = message.body;
      for (const match of message.body.matchAll(/https?:\/\/[^\s<>]+/g)) {
        try { const url = new URL(match[0]); if (url.origin !== location.origin) continue;
          const a = document.createElement('a'); a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.className = 'pbtn secondary'; a.textContent = url.searchParams.get('action') === 'confirm' ? 'Abrir confirmação ↗' : url.searchParams.get('action') === 'unsubscribe' ? 'Abrir cancelamento ↗' : 'Abrir ligação ↗'; dialog.querySelector('.comms-preview-links').append(a);
        } catch { /* Only valid links from this origin can open here. */ }
      }
      container.append(dialog); dialog.showModal(); dialog.querySelector('[data-close]').onclick = () => dialog.close(); dialog.onclose = () => dialog.remove();
    } catch (error) { notice(container, error.message, true); } finally { button.disabled = false; }
  });
  container.querySelectorAll('[data-retry]').forEach(button => button.onclick = () => confirmation(container, 'Confirmou com o fornecedor que a mensagem não foi entregue? Repetir um envio com entrega incerta pode duplicar a mensagem.', async () => { await api('/api/communications/retry', { id: button.dataset.retry }); await refresh({ message: 'Envio colocado de novo na fila.' }); }));
}
