// Gestão de contas do painel: imprime o SQL para colar na consola do Neon. Nunca liga a uma base de dados.
// Uso: node scripts/conta.mjs adicionar <email>   |   node scripts/conta.mjs desativar <email>
import { passwordRecord } from '../server/auth.js';
import { MIN_PASSWORD_LENGTH, addAccountSql, deactivateAccountSql, normalizeEmail } from './conta-sql.mjs';

/** Lê uma linha do terminal sem eco (modo raw). */
function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stderr } = process;
    if (!stdin.isTTY) return reject(new Error('É preciso um terminal interativo para ler a palavra-passe.'));
    stderr.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const finish = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n' || char === '\u0004') return finish();
        if (char === '\u0003') return finish(new Error('Cancelado.'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function main([command, emailArgument]) {
  if (!['adicionar', 'desativar'].includes(command) || !emailArgument) {
    throw new Error('Uso: node scripts/conta.mjs adicionar|desativar <email>');
  }
  const email = normalizeEmail(emailArgument);
  if (command === 'desativar') {
    console.log(deactivateAccountSql(email));
    return;
  }
  const password = await readHidden('Palavra-passe: ');
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`A palavra-passe deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  if (password !== await readHidden('Repita a palavra-passe: ')) throw new Error('As palavras-passe não coincidem.');
  console.log(addAccountSql(email, await passwordRecord(password)));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
