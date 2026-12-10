-- Worked hours per location for a date range (unpaid lunch deducted).
-- Params: :location_id (optional), :from, :to

SELECT
    l.id AS location_id,
    l.name AS location_name,
    l.location_type,
    te.worker_id,
    w.first_name,
    w.last_name,
    te.id AS time_entry_id,
    te.punched_in_at,
    te.punched_out_at,
    EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
        AS gross_hours,
    COALESCE(SUM(
        CASE
            WHEN lb.is_paid THEN 0
            WHEN lb.ended_at IS NULL THEN 0
            ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
        END
    ), 0) AS unpaid_lunch_hours,
    EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
        - COALESCE(SUM(
            CASE
                WHEN lb.is_paid THEN 0
                WHEN lb.ended_at IS NULL THEN 0
                ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
            END
        ), 0) AS net_hours
FROM time_entries te
JOIN locations l ON l.id = te.location_id
JOIN workers w ON w.id = te.worker_id
LEFT JOIN lunch_breaks lb ON lb.time_entry_id = te.id
WHERE te.punched_out_at IS NOT NULL
  AND te.punched_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND te.punched_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND te.location_id = '00000000-0000-0000-0000-000000000000'
GROUP BY
    l.id, l.name, l.location_type,
    te.worker_id, w.first_name, w.last_name,
    te.id, te.punched_in_at, te.punched_out_at
ORDER BY l.name, te.punched_in_at;
