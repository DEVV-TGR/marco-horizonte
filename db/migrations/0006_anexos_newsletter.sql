ALTER TABLE campaigns ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]';
ALTER TABLE mail ADD COLUMN attachment_delivery jsonb;
