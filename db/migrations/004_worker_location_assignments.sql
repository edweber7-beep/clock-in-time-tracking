-- Which workers are assigned to which locations (store or property).

CREATE TABLE worker_location_assignments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id) ON DELETE CASCADE,
    location_id     uuid NOT NULL REFERENCES locations (id) ON DELETE CASCADE,
    starts_on       date NOT NULL DEFAULT (CURRENT_DATE),
    ends_on         date,
    is_primary      boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT worker_location_assignments_date_range CHECK (
        ends_on IS NULL OR ends_on >= starts_on
    )
);

CREATE UNIQUE INDEX worker_location_assignments_active_uidx
    ON worker_location_assignments (worker_id, location_id, starts_on);

CREATE INDEX worker_location_assignments_location_idx
    ON worker_location_assignments (location_id);

CREATE INDEX worker_location_assignments_worker_idx
    ON worker_location_assignments (worker_id);
