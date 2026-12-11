-- Effective auto-lunch policy per worker/location assignment.
-- Default trigger: offset_from_shift_start (240 min after punch-in).
-- Optional alternative: scheduled_time.
-- Precedence: worker override (when set) > location default > off.

SELECT
    worker_id,
    first_name,
    last_name,
    location_id,
    location_name,
    location_timezone,
    worker_auto_lunch_override,
    location_auto_lunch_enabled,
    effective_auto_lunch_enabled,
    enabled_source,
    effective_trigger_type,
    effective_offset_minutes,
    effective_trigger_time,
    effective_duration_minutes,
    effective_is_paid
FROM worker_location_auto_lunch_settings
WHERE ends_on IS NULL OR ends_on >= CURRENT_DATE
ORDER BY last_name, first_name, location_name;
