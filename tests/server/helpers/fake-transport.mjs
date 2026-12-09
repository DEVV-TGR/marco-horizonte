// Transporte SMTP falso com a interface de createTransport (server/communications/mail.js): send({ from, to, raw }).
// Regista cada envio e permite simular falhas e atrasos (para intercalar dois dispatch ao mesmo tempo).

export function createFakeTransport() {
  const transport = {
    sent: [],
    /** Erro a lançar nos próximos envios (null = sucesso). */
    failWith: null,
    /** Milissegundos de espera em cada envio. */
    delay: 0,
    async send({ from, to, raw }) {
      if (transport.delay) await new Promise(resolve => setTimeout(resolve, transport.delay));
      if (transport.failWith) throw transport.failWith;
      transport.sent.push({ from, to, raw: Buffer.from(raw) });
    }
  };
  return transport;
}
