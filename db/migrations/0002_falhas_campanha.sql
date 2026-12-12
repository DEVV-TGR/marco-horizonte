-- Mantém o resultado agregado depois de o histórico pessoal de e-mails ser apagado pela retenção.
ALTER TABLE campaigns ADD COLUMN had_purged_failure boolean NOT NULL DEFAULT false;
