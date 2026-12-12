-- Cursor da limpeza dos CV (Tarefa 11), para um grupo de CV sempre a falhar não bloquear os outros pedidos expirados.
--   cv_failed_at   última vez que o CV deste pedido esteve num del() do Blob que falhou; os que nunca falharam
--                  passam à frente e os que acabaram de falhar vão para o fim da fila.
--   cv_retry_size  tamanho do grupo em que o CV volta a ser tentado (metade do grupo que falhou; 1 = isolado).
--                  A subdivisão continua na execução seguinte em vez de recomeçar em lotes de 100.
ALTER TABLE submissions ADD COLUMN cv_failed_at timestamptz;
ALTER TABLE submissions ADD COLUMN cv_retry_size smallint CHECK (cv_retry_size BETWEEN 1 AND 100);
