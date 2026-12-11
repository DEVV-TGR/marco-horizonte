-- Cursor da limpeza dos CV (Tarefa 11): última vez que o CV deste pedido esteve num del() do Blob que falhou.
-- Os pedidos que ainda não falharam passam à frente, para um grupo de CV sempre a falhar não bloquear os outros.
ALTER TABLE submissions ADD COLUMN cv_failed_at timestamptz;
