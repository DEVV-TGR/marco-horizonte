import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Revisão final (I7): quando /data/*.json falha (função ou Blob em baixo), a página inicial usa a cópia
// estática dos dados base em public/data/reserva/. A cópia tem de ser igual a conteudo/base/.
test('public/data/reserva/ é uma cópia exata de conteudo/base/ (config, lojas e folheto)', () => {
  for (const name of ['config', 'lojas', 'folheto']) {
    assert.equal(
      readFileSync(`public/data/reserva/${name}.json`, 'utf8'),
      readFileSync(`conteudo/base/${name}.json`, 'utf8'),
      `${name}.json: copiar de novo com «cp conteudo/base/${name}.json public/data/reserva/»`
    );
  }
});

test('a página inicial recorre à reserva e mostra mensagens para o visitante, não para programadores', () => {
  const app = readFileSync('public/js/app.js', 'utf8');
  assert.match(app, /data\/reserva\/\$\{name\}\.json/);
  assert.match(app, /contentMode: "server"/);
  assert.match(app, /podem estar desatualizados/);
  assert.doesNotMatch(app, /verifique os ficheiros de dados/);
});
