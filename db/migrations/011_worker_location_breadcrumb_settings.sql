-- Effective GPS breadcrumb capture settings per worker + location assignment.
-- Precedence: worker override (when NOT NULL) > location default > off.

CREATE OR REPLACE VIEW worker_location_breadcrumb_settings AS
SELECT
    wla.id AS assignment_id,
    w.id AS worker_id,
    l.id AS location_id,
    w.first_name,
    w.last_name,
    l.name AS location_name,
    w.breadcrumbs_enabled AS worker_breadcrumbs_override,
    w.breadcrumb_interval_seconds AS worker_interval_override,
    l.breadcrumbs_enabled AS location_breadcrumbs_enabled,
    l.breadcrumb_interval_seconds AS location_interval_seconds,
    COALESCE(w.breadcrumbs_enabled, l.breadcrumbs_enabled, false)
        AS effective_breadcrumbs_enabled,
    CASE
        WHEN NOT COALESCE(w.breadcrumbs_enabled, l.breadcrumbs_enabled, false)
            THEN NULL
        ELSE COALESCE(
            w.breadcrumb_interval_seconds,
            l.breadcrumb_interval_seconds
        )
    END AS effective_breadcrumb_interval_seconds,
    CASE
        WHEN w.breadcrumbs_enabled IS NOT NULL THEN 'worker'
        WHEN l.breadcrumbs_enabled THEN 'location'
        ELSE 'default_off'
    END AS enabled_source,
    CASE
        WHEN NOT COALESCE(w.breadcrumbs_enabled, l.breadcrumbs_enabled, false)
            THEN NULL
        WHEN w.breadcrumb_interval_seconds IS NOT NULL THEN 'worker'
        WHEN l.breadcrumb_interval_seconds IS NOT NULL THEN 'location'
        ELSE NULL
    END AS interval_source,
    wla.starts_on,
    wla.ends_on,
    wla.is_primary
FROM worker_location_assignments wla
JOIN workers w ON w.id = wla.worker_id
JOIN locations l ON l.id = wla.location_id;
