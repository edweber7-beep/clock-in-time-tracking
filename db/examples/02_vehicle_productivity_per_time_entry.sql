-- Vehicle productivity metrics linked to each time entry (payroll/productivity).
-- Sessions remain independent; metrics rows are the hours↔vehicle attribution.

SELECT
    te.id AS time_entry_id,
    te.location_id,
    l.name AS location_name,
    te.worker_id,
    w.first_name,
    w.last_name,
    te.punched_in_at,
    te.punched_out_at,
    vs.id AS vehicle_session_id,
    vs.vehicle_identifier,
    vs.checked_in_at,
    vs.checked_out_at,
    vpm.metric_key,
    vpm.metric_value,
    vpm.unit,
    vpm.attributable_work_seconds
FROM time_entries te
JOIN locations l ON l.id = te.location_id
JOIN workers w ON w.id = te.worker_id
JOIN vehicle_productivity_metrics vpm ON vpm.time_entry_id = te.id
JOIN vehicle_sessions vs ON vs.id = vpm.vehicle_session_id
WHERE te.punched_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND te.punched_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND te.location_id = '00000000-0000-0000-0000-000000000000'
ORDER BY te.punched_in_at, vs.vehicle_identifier, vpm.metric_key;
