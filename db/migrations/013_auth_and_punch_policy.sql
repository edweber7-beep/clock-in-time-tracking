-- Auth credentials, payroll API keys, worker notifications, and
-- location punch policy for clients without GPS (e.g. Windows PC / Expo web).

ALTER TABLE workers
    ADD COLUMN password_hash text;

COMMENT ON COLUMN workers.password_hash IS
    'bcrypt hash for worker login; NULL until credentials are set.';

CREATE TABLE admin_users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           text NOT NULL,
    password_hash   text NOT NULL,
    display_name    text,
    role            text NOT NULL DEFAULT 'admin'
                    CHECK (role IN ('admin', 'manager')),
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX admin_users_email_uidx
    ON admin_users (lower(email));

CREATE TABLE api_keys (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    key_prefix      text NOT NULL,
    key_hash        text NOT NULL,
    scopes          text[] NOT NULL DEFAULT '{}',
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    last_used_at    timestamptz
);

CREATE INDEX api_keys_prefix_idx ON api_keys (key_prefix) WHERE is_active;

-- Desk/PC punch policy and geofence enforcement at the location.
ALTER TABLE locations
    ADD COLUMN allow_punch_without_gps boolean NOT NULL DEFAULT true,
    ADD COLUMN geofence_enforcement text NOT NULL DEFAULT 'block'
        CHECK (geofence_enforcement IN ('block', 'warn', 'off'));

COMMENT ON COLUMN locations.allow_punch_without_gps IS
    'When true, punches without coordinates (PC/browser) are allowed if the worker is assigned; result recorded as skipped.';
COMMENT ON COLUMN locations.geofence_enforcement IS
    'block = reject outside punches; warn = allow and record outside; off = skip spatial check.';

CREATE TABLE worker_notifications (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id) ON DELETE CASCADE,
    kind            text NOT NULL,
    title           text NOT NULL,
    body            text,
    payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now(),
    read_at         timestamptz
);

CREATE INDEX worker_notifications_worker_created_idx
    ON worker_notifications (worker_id, created_at DESC);
CREATE INDEX worker_notifications_unread_idx
    ON worker_notifications (worker_id)
    WHERE read_at IS NULL;
