-- Esquema inicial (A4). Todas as datas em timestamptz.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
  email text PRIMARY KEY CHECK (email = lower(email)),
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  email text NOT NULL REFERENCES accounts (email) ON DELETE CASCADE,
  account_version text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE rate_limits (
  bucket text NOT NULL,
  key_hash text NOT NULL,
  count integer NOT NULL,
  window_ends timestamptz NOT NULL,
  PRIMARY KEY (bucket, key_hash)
);

CREATE TABLE store_overrides (
  id text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE content_state (
  id integer PRIMARY KEY CHECK (id = 1),
  updated_at timestamptz
);
INSERT INTO content_state (id, updated_at) VALUES (1, NULL);

CREATE TABLE flyer (
  id integer PRIMARY KEY CHECK (id = 1),
  metadata jsonb NOT NULL,
  blob_url text NOT NULL,
  blob_pathname text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('message', 'career')),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  stores jsonb,
  category text,
  message text,
  cv_pathname text,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'handled')),
  privacy_version text
);

CREATE TABLE subscribers (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending', 'active', 'unsubscribed')),
  token_hash text,
  expires_at timestamptz,
  unsubscribe_token_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  withdrawn_at timestamptz,
  version text,
  consent text
);

CREATE TABLE campaigns (
  id text PRIMARY KEY,
  subject text NOT NULL,
  body text NOT NULL,
  flyer boolean NOT NULL DEFAULT false,
  state text NOT NULL CHECK (state IN ('draft', 'local', 'queued', 'sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mail (
  id text PRIMARY KEY,
  recipient text NOT NULL,
  subject text NOT NULL,
  mime bytea,
  state text NOT NULL CHECK (state IN ('local', 'queued', 'sending', 'sent', 'failed', 'uncertain', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sending_since timestamptz,
  campaign_id text,
  subscriber_id text,
  submission_id text,
  error text
);
CREATE INDEX mail_state_created_at_idx ON mail (state, created_at);
