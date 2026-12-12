// Limites de tentativas: contador por (bucket, chave pseudonimizada) com janela fixa, atómico na base de dados.

/**
 * Regista uma tentativa. Devolve 0 se permitida, ou os segundos (≥ 1) até a janela terminar se excedeu o limite.
 * Uma só instrução: o contador reinicia-se quando a janela anterior já terminou.
 * @param {{ query: Function }} db
 */
export async function hit(db, bucket, keyHash, { max, windowSeconds, now }) {
  const { rows } = await db.query(
    `INSERT INTO rate_limits (bucket, key_hash, count, window_ends)
     VALUES ($1, $2, 1, to_timestamp(($3::float8 + $4::float8 * 1000) / 1000.0))
     ON CONFLICT (bucket, key_hash) DO UPDATE SET
       count = CASE WHEN rate_limits.window_ends <= to_timestamp($3::float8 / 1000.0) THEN 1 ELSE rate_limits.count + 1 END,
       window_ends = CASE WHEN rate_limits.window_ends <= to_timestamp($3::float8 / 1000.0)
                          THEN to_timestamp(($3::float8 + $4::float8 * 1000) / 1000.0) ELSE rate_limits.window_ends END
     RETURNING count, (extract(epoch from window_ends) * 1000)::float8 AS ends`,
    [bucket, keyHash, now, windowSeconds]
  );
  const { count, ends } = rows[0];
  if (count <= max) return 0;
  return Math.max(1, Math.ceil((ends - now) / 1000));
}

/** Apaga o contador (usado depois de um início de sessão bem-sucedido). */
export async function clear(db, bucket, keyHash) {
  await db.query('DELETE FROM rate_limits WHERE bucket = $1 AND key_hash = $2', [bucket, keyHash]);
}
