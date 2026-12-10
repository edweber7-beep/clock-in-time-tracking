-- Vehicle check-in/out as its OWN entity.
-- Linked to worker, location, and (optionally) a time entry for productivity
-- association, but lifecycle (check-in/out times) is independent of punch hours
-- so payroll can pull hours and vehicle productivity separately.

CREATE TABLE vehicle_sessions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id),
    location_id     uuid NOT NULL REFERENCES locations (id),
    -- Nullable so a session can start/end on its own timeline; set when
    -- associating the session with worked hours for productivity reporting.
    time_entry_id   uuid REFERENCES time_entries (id) ON DELETE SET NULL,
    vehicle_identifier text NOT NULL,
    checked_in_at   timestamptz NOT NULL,
    checked_out_at  timestamptz,
    check_in_coords     geography(Point, 4326),
    check_out_coords    geography(Point, 4326),
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT vehicle_sessions_out_after_in CHECK (
        checked_out_at IS NULL OR checked_out_at >= checked_in_at
    )
);

CREATE INDEX vehicle_sessions_location_idx ON vehicle_sessions (location_id);
CREATE INDEX vehicle_sessions_location_checked_in_idx
    ON vehicle_sessions (location_id, checked_in_at);
CREATE INDEX vehicle_sessions_worker_checked_in_idx
    ON vehicle_sessions (worker_id, checked_in_at);
CREATE INDEX vehicle_sessions_time_entry_idx
    ON vehicle_sessions (time_entry_id)
    WHERE time_entry_id IS NOT NULL;
CREATE INDEX vehicle_sessions_vehicle_idx
    ON vehicle_sessions (vehicle_identifier, checked_in_at);
CREATE INDEX vehicle_sessions_open_idx
    ON vehicle_sessions (worker_id)
    WHERE checked_out_at IS NULL;
