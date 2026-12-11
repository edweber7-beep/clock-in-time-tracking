-- Auto-lunch break events: notification status, early manual returns,
-- and scheduled vs actual end times.

SELECT
    lb.id AS lunch_break_id,
    te.id AS time_entry_id,
    te.location_id,
    l.name AS location_name,
    te.worker_id,
    w.first_name,
    w.last_name,
    lb.started_at,
    lb.ended_at,
    lb.scheduled_end_at,
    lb.started_source,
    lb.ended_source,
    lb.notification_sent_at,
    lb.is_paid,
    lb.ended_early,
    CASE
        WHEN lb.ended_at IS NULL AND lb.started_source = 'auto'
            THEN true
        ELSE false
    END AS awaiting_auto_or_manual_end
FROM lunch_breaks lb
JOIN time_entries te ON te.id = lb.time_entry_id
JOIN locations l ON l.id = te.location_id
JOIN workers w ON w.id = te.worker_id
WHERE lb.started_source = 'auto'
  AND lb.started_at >= timestamptz '2026-01-01 00:00:00+00'
ORDER BY lb.started_at DESC;
