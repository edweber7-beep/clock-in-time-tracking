-- Outside-sales client accounts and client visits.
-- Workers punch in (time_entries), then check into a client visit that tracks
-- time with that customer. Visit duration is a SUBSET of the open time entry
-- (productivity / CRM attribution only — not additional payable hours).
-- Numbered 014 so it does not collide with API PR migration 013.

-- ---------------------------------------------------------------------------
-- Clients (customer accounts)
-- ---------------------------------------------------------------------------
CREATE TABLE clients (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    -- Territory / home location (store or property) for reporting & assignment.
    location_id     uuid NOT NULL REFERENCES locations (id),
    address_line1   text,
    address_line2   text,
    city            text,
    region          text,
    postal_code     text,
    country_code    char(2),
    geo_point       geography(Point, 4326),
    -- Optional visit geofence: radius meters around geo_point.
    geofence_radius_meters numeric(10, 2)
                    CHECK (
                        geofence_radius_meters IS NULL
                        OR geofence_radius_meters > 0
                    ),
    -- CRM deep-link / sync identity (provider choice TBD at app layer).
    crm_provider    text,
    crm_external_id text,
    crm_url         text,
    is_active       boolean NOT NULL DEFAULT true,
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT clients_geofence_needs_point CHECK (
        geofence_radius_meters IS NULL OR geo_point IS NOT NULL
    ),
    CONSTRAINT clients_crm_pair CHECK (
        (crm_provider IS NULL AND crm_external_id IS NULL)
        OR (crm_provider IS NOT NULL AND crm_external_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX clients_crm_external_uidx
    ON clients (crm_provider, crm_external_id)
    WHERE crm_external_id IS NOT NULL;

CREATE INDEX clients_location_idx ON clients (location_id);
CREATE INDEX clients_name_idx ON clients (name);
CREATE INDEX clients_active_idx ON clients (is_active) WHERE is_active;
CREATE INDEX clients_geo_point_gist ON clients USING gist (geo_point);

COMMENT ON TABLE clients IS
    'Customer accounts for outside sales; CRM fields open the record in an external CRM.';
COMMENT ON COLUMN clients.location_id IS
    'Assigned territory / location for per-location reporting.';
COMMENT ON COLUMN clients.geofence_radius_meters IS
    'Optional radius around geo_point for visit check-in verification.';

-- ---------------------------------------------------------------------------
-- Client visits (own entity; nested under an open time entry)
-- ---------------------------------------------------------------------------
CREATE TABLE client_visits (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id),
    time_entry_id   uuid NOT NULL REFERENCES time_entries (id),
    client_id       uuid NOT NULL REFERENCES clients (id),
    -- Denormalized location scope for reporting (usually client's territory
    -- and/or the time entry's location).
    location_id     uuid NOT NULL REFERENCES locations (id),
    checked_in_at   timestamptz NOT NULL,
    checked_out_at  timestamptz,
    check_in_coords     geography(Point, 4326),
    check_out_coords    geography(Point, 4326),
    geofence_verified   boolean NOT NULL DEFAULT false,
    source          text NOT NULL DEFAULT 'manual'
                    CHECK (source IN ('auto', 'manual')),
    notes           text,
    outcome         text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_visits_out_after_in CHECK (
        checked_out_at IS NULL OR checked_out_at >= checked_in_at
    )
);

-- Only one open visit per worker at a time.
CREATE UNIQUE INDEX client_visits_one_open_per_worker_uidx
    ON client_visits (worker_id)
    WHERE checked_out_at IS NULL;

CREATE INDEX client_visits_worker_checked_in_idx
    ON client_visits (worker_id, checked_in_at);
CREATE INDEX client_visits_client_checked_in_idx
    ON client_visits (client_id, checked_in_at);
CREATE INDEX client_visits_location_checked_in_idx
    ON client_visits (location_id, checked_in_at);
CREATE INDEX client_visits_time_entry_idx
    ON client_visits (time_entry_id, checked_in_at);
CREATE INDEX client_visits_check_in_coords_gist
    ON client_visits USING gist (check_in_coords);

COMMENT ON TABLE client_visits IS
    'Customer visit sessions nested under a work time entry; visit time is not extra pay.';
COMMENT ON COLUMN client_visits.geofence_verified IS
    'True when check-in coords were inside the client geofence (if configured).';
COMMENT ON COLUMN client_visits.source IS
    'auto = system/geofence-triggered; manual = worker started the visit.';

-- Enforce: visit belongs to the time entry's worker, and visit window sits
-- inside the time entry punch window (visit ⊆ worked hours).
CREATE OR REPLACE FUNCTION client_visits_enforce_time_entry_window()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    te record;
BEGIN
    SELECT worker_id, punched_in_at, punched_out_at
    INTO te
    FROM time_entries
    WHERE id = NEW.time_entry_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'client_visits: time_entry % not found', NEW.time_entry_id;
    END IF;

    IF NEW.worker_id IS DISTINCT FROM te.worker_id THEN
        RAISE EXCEPTION
            'client_visits: worker_id (%) must match time_entry.worker_id (%)',
            NEW.worker_id, te.worker_id;
    END IF;

    IF NEW.checked_in_at < te.punched_in_at THEN
        RAISE EXCEPTION
            'client_visits: checked_in_at (%) must be on/after punched_in_at (%)',
            NEW.checked_in_at, te.punched_in_at;
    END IF;

    -- Open visits require an open time entry.
    IF NEW.checked_out_at IS NULL AND te.punched_out_at IS NOT NULL THEN
        RAISE EXCEPTION
            'client_visits: cannot keep an open visit on a closed time entry';
    END IF;

    IF NEW.checked_out_at IS NOT NULL AND te.punched_out_at IS NOT NULL
       AND NEW.checked_out_at > te.punched_out_at THEN
        RAISE EXCEPTION
            'client_visits: checked_out_at (%) must be on/before punched_out_at (%)',
            NEW.checked_out_at, te.punched_out_at;
    END IF;

    IF NEW.checked_out_at IS NOT NULL AND NEW.checked_out_at < te.punched_in_at THEN
        RAISE EXCEPTION
            'client_visits: checked_out_at (%) must be on/after punched_in_at (%)',
            NEW.checked_out_at, te.punched_in_at;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER client_visits_time_entry_window_trg
    BEFORE INSERT OR UPDATE OF worker_id, time_entry_id, checked_in_at, checked_out_at
    ON client_visits
    FOR EACH ROW
    EXECUTE FUNCTION client_visits_enforce_time_entry_window();

-- ---------------------------------------------------------------------------
-- Reporting view: visit time vs worked hours (visit ⊆ time entry)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW client_visit_time_summary AS
SELECT
    cv.id AS client_visit_id,
    cv.worker_id,
    w.first_name,
    w.last_name,
    cv.client_id,
    c.name AS client_name,
    cv.location_id,
    l.name AS location_name,
    cv.time_entry_id,
    te.punched_in_at,
    te.punched_out_at,
    cv.checked_in_at,
    cv.checked_out_at,
    cv.geofence_verified,
    cv.source,
    cv.outcome,
    CASE
        WHEN te.punched_out_at IS NULL THEN NULL
        ELSE EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
    END AS worked_hours,
    CASE
        WHEN cv.checked_out_at IS NULL THEN NULL
        ELSE EXTRACT(EPOCH FROM (cv.checked_out_at - cv.checked_in_at)) / 3600.0
    END AS visit_hours,
    CASE
        WHEN te.punched_out_at IS NULL OR cv.checked_out_at IS NULL THEN NULL
        WHEN EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) = 0 THEN NULL
        ELSE (
            EXTRACT(EPOCH FROM (cv.checked_out_at - cv.checked_in_at))
            / EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at))
        )
    END AS visit_share_of_worked_hours,
    c.crm_provider,
    c.crm_external_id,
    c.crm_url
FROM client_visits cv
JOIN workers w ON w.id = cv.worker_id
JOIN clients c ON c.id = cv.client_id
JOIN locations l ON l.id = cv.location_id
JOIN time_entries te ON te.id = cv.time_entry_id;

COMMENT ON VIEW client_visit_time_summary IS
    'Visit hours are a subset of worked hours on the linked time entry; not additional pay.';
