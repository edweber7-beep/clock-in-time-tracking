-- GPS breadcrumbs captured while on shift and/or in a vehicle session.
-- Capture is gated by locations.breadcrumbs_enabled + interval_seconds.
-- Must reference a time_entry and/or vehicle_session (at least one).

CREATE TABLE location_breadcrumbs (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id           uuid NOT NULL REFERENCES workers (id),
    location_id         uuid NOT NULL REFERENCES locations (id),
    time_entry_id       uuid REFERENCES time_entries (id) ON DELETE CASCADE,
    vehicle_session_id  uuid REFERENCES vehicle_sessions (id) ON DELETE CASCADE,
    geom                geography(Point, 4326) NOT NULL,
    recorded_at         timestamptz NOT NULL,
    accuracy_meters     numeric(10, 2)
                        CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0),
    speed_mps           numeric(10, 3)
                        CHECK (speed_mps IS NULL OR speed_mps >= 0),
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT location_breadcrumbs_parent_required CHECK (
        time_entry_id IS NOT NULL OR vehicle_session_id IS NOT NULL
    )
);

-- Time-ordered indexes for trail playback and per-location reporting.
CREATE INDEX location_breadcrumbs_location_recorded_idx
    ON location_breadcrumbs (location_id, recorded_at);
CREATE INDEX location_breadcrumbs_worker_recorded_idx
    ON location_breadcrumbs (worker_id, recorded_at);
CREATE INDEX location_breadcrumbs_time_entry_recorded_idx
    ON location_breadcrumbs (time_entry_id, recorded_at)
    WHERE time_entry_id IS NOT NULL;
CREATE INDEX location_breadcrumbs_vehicle_session_recorded_idx
    ON location_breadcrumbs (vehicle_session_id, recorded_at)
    WHERE vehicle_session_id IS NOT NULL;

-- Spatial index for map / trail queries.
CREATE INDEX location_breadcrumbs_geom_gist
    ON location_breadcrumbs USING gist (geom);
