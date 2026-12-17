import assert from 'node:assert/strict';

// Critérios comuns aos dois coletores; a validação é aplicada ao relatório completo.
export function verificar(report) {
  assert.ok(report.rows?.length > 0, 'faltam observações de páginas');
  assert.deepEqual(report.exceptions ?? [], [], 'exceções no Chrome');
  for (const row of report.rows) {
    const label = `${row.engine ?? 'Chrome'} ${row.path} ${row.width ?? ''}×${row.height ?? ''}`;
    assert.equal(row.status, row.path === '/qa-pagina-inexistente' ? 404 : 200, label);
    for (const key of ['overflow', 'bottomOverflow', 'initialOverflow', 'finalOverflow']) {
      if (key in row) assert.equal(row[key], 0, `${label}: ${key}`);
    }
    if ('title' in row) assert.equal(row.title, true, `${label}: título`);
    // O login contém também o título do formulário de recuperação, inicialmente oculto.
    if ('h1' in row) assert.ok(row.h1 >= 1, `${label}: h1`);
    if ('h1Visible' in row) assert.equal(row.h1Visible, 1, `${label}: h1 visível`);
  }
  for (const [name, engine] of Object.entries(report.engines ?? {})) {
    assert.equal(engine.error, undefined, `${name}: erro do coletor`);
    assert.deepEqual(engine.exceptions, [], `${name}: exceções`);
    assert.equal(engine.menu.expanded, 'true', `${name}: menu aberto`);
    assert.equal(engine.menu.focusEntered, true, `${name}: foco dentro do menu`);
    assert.equal(engine.menu.focusReturned, true, `${name}: retorno do foco`);
  }
  const menu = report.extra?.menuTeclado;
  if (menu) {
    assert.equal(menu.focusEntered, true, 'Chrome: foco dentro do menu');
    assert.equal(menu.focusReturned, true, 'Chrome: retorno do foco');
  }
  for (const [name, value] of Object.entries(report.flows ?? {})) {
    if (name === 'respostaInesperada') assert.deepEqual(value, { preservado: true, mostraErro: true });
    else assert.equal(value, true, `percurso ${name}`);
  }
  return report;
}
