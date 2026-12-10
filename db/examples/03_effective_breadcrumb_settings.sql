-- Effective GPS breadcrumb settings for each worker/location assignment.
-- Precedence: worker override (when set) > location default > off.

SELECT
    worker_id,
    first_name,
    last_name,
    location_id,
    location_name,
    worker_breadcrumbs_override,
    location_breadcrumbs_enabled,
    effective_breadcrumbs_enabled,
    enabled_source,
    worker_interval_override,
    location_interval_seconds,
    effective_breadcrumb_interval_seconds,
    interval_source
FROM worker_location_breadcrumb_settings
WHERE ends_on IS NULL OR ends_on >= CURRENT_DATE
ORDER BY last_name, first_name, location_name;
