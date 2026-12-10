-- Location-scoped geofences: radius (center + meters) or polygon.
-- `geom` is always populated for spatial checks; radius fences also keep
-- center/radius_meters as the editable source parameters.

CREATE TABLE geofences (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id     uuid NOT NULL REFERENCES locations (id) ON DELETE CASCADE,
    name            text NOT NULL,
    fence_type      text NOT NULL
                    CHECK (fence_type IN ('radius', 'polygon')),
    center          geography(Point, 4326),
    radius_meters   numeric(10, 2),
    -- Search / containment geometry (circle buffer or explicit polygon).
    geom            geography(Polygon, 4326) NOT NULL,
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT geofences_radius_params CHECK (
        (
            fence_type = 'radius'
            AND center IS NOT NULL
            AND radius_meters IS NOT NULL
            AND radius_meters > 0
        )
        OR (
            fence_type = 'polygon'
            AND center IS NULL
            AND radius_meters IS NULL
        )
    )
);

CREATE INDEX geofences_location_idx ON geofences (location_id);
CREATE INDEX geofences_location_active_idx
    ON geofences (location_id)
    WHERE is_active;
CREATE INDEX geofences_geom_gist ON geofences USING gist (geom);
