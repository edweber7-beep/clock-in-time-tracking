-- Worker punch in/out, always scoped to a location.
-- Captures coordinates and geofence validation result at each punch.

CREATE TABLE time_entries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id),
    location_id     uuid NOT NULL REFERENCES locations (id),
    punched_in_at   timestamptz NOT NULL,
    punched_out_at  timestamptz,
    punch_in_coords     geography(Point, 4326),
    punch_out_coords    geography(Point, 4326),
    punch_in_geofence_id    uuid REFERENCES geofences (id) ON DELETE SET NULL,
    punch_out_geofence_id   uuid REFERENCES geofences (id) ON DELETE SET NULL,
    -- Result of server-side fence check at punch time.
    punch_in_geofence_result    text NOT NULL
        CHECK (punch_in_geofence_result IN (
            'inside', 'outside', 'unknown', 'skipped'
        )),
    punch_out_geofence_result   text
        CHECK (
            punch_out_geofence_result IS NULL
            OR punch_out_geofence_result IN (
                'inside', 'outside', 'unknown', 'skipped'
            )
        ),
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT time_entries_out_after_in CHECK (
        punched_out_at IS NULL OR punched_out_at >= punched_in_at
    )
);

-- Per-location reporting / payroll filters.
CREATE INDEX time_entries_location_idx ON time_entries (location_id);
CREATE INDEX time_entries_location_punched_in_idx
    ON time_entries (location_id, punched_in_at);
CREATE INDEX time_entries_worker_punched_in_idx
    ON time_entries (worker_id, punched_in_at);
CREATE INDEX time_entries_open_idx
    ON time_entries (worker_id)
    WHERE punched_out_at IS NULL;
