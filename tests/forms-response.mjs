import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document = { querySelectorAll: () => [], querySelector: () => null };
const { api, submitPublic } = await import('../public/js/forms.js');

const unexpected = /Não foi possível confirmar o envio/;
test('formulários exigem uma mensagem de confirmação num JSON válido', async () => {
  for (const response of [
    new Response('<html>Manutenção</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    Response.json(null),
    Response.json({ message: '  ' }),
    Response.json({ message: { text: 'guardado' } }),
    new Response(null, { status: 204 })
  ]) {
    globalThis.fetch = async () => response;
    await assert.rejects(submitPublic('/api/messages', {}), unexpected);
  }

  globalThis.fetch = async () => Response.json({ message: 'Pedido registado.' });
  assert.equal(await submitPublic('/api/messages', {}), 'Pedido registado.');
});

test('o cliente partilhado conserva a resposta estruturada usada pelo painel', async () => {
  globalThis.fetch = async () => Response.json({ ok: true });
  assert.deepEqual(await api('/api/communications/status', {}), { ok: true });
});

test('formulários preservam os erros JSON e o limite da plataforma em texto', async () => {
  globalThis.fetch = async () => Response.json({ error: 'Selecione o tipo de mensagem.' }, { status: 400 });
  await assert.rejects(api('/api/messages', {}), /Selecione o tipo de mensagem/);

  globalThis.fetch = async () => new Response('Payload Too Large', { status: 413 });
  await assert.rejects(api('/api/careers', new FormData()), /O pedido excede o limite permitido/);
});
