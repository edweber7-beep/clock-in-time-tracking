-- Workers who punch in/out and operate vehicles.
-- Breadcrumb columns are nullable overrides: when set they win over the
-- per-location default (see worker_location_breadcrumb_settings view).

CREATE TABLE workers (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    external_payroll_id text,
    first_name      text NOT NULL,
    last_name       text NOT NULL,
    email           text,
    phone           text,
    is_active       boolean NOT NULL DEFAULT true,
    -- NULL = inherit location setting; true/false = force on/off for this worker.
    breadcrumbs_enabled         boolean,
    breadcrumb_interval_seconds integer
                    CHECK (
                        breadcrumb_interval_seconds IS NULL
                        OR breadcrumb_interval_seconds > 0
                    ),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX workers_external_payroll_id_uidx
    ON workers (external_payroll_id)
    WHERE external_payroll_id IS NOT NULL;

CREATE INDEX workers_name_idx ON workers (last_name, first_name);
CREATE INDEX workers_active_idx ON workers (is_active) WHERE is_active;
