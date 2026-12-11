-- Locations are stores or properties. Hours, geofences, vehicle sessions,
-- and breadcrumbs are scoped here for per-location reporting and payroll.

CREATE TABLE locations (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    location_type   text NOT NULL
                    CHECK (location_type IN ('store', 'property')),
    address_line1   text,
    address_line2   text,
    city            text,
    region          text,
    postal_code     text,
    country_code    char(2),
    -- Optional map pin / site centroid (WGS84).
    geo_point       geography(Point, 4326),
    is_active       boolean NOT NULL DEFAULT true,
    -- GPS breadcrumb capture is configurable per location.
    breadcrumbs_enabled     boolean NOT NULL DEFAULT false,
    breadcrumb_interval_seconds integer
                    CHECK (
                        breadcrumb_interval_seconds IS NULL
                        OR breadcrumb_interval_seconds > 0
                    ),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT locations_breadcrumbs_interval_when_enabled CHECK (
        breadcrumbs_enabled = false
        OR breadcrumb_interval_seconds IS NOT NULL
    )
);

CREATE INDEX locations_type_idx ON locations (location_type);
CREATE INDEX locations_geo_point_gist ON locations USING gist (geo_point);
CREATE INDEX locations_active_idx ON locations (is_active) WHERE is_active;
