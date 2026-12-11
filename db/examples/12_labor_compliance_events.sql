-- Compliance events (missed/late meal, missed rest, auto-lunch without relief).

SELECT
    e.id AS event_id,
    e.event_type,
    e.severity,
    e.detected_at,
    e.jurisdiction_code,
    e.location_id,
    l.name AS location_name,
    e.worker_id,
    w.first_name,
    w.last_name,
    e.time_entry_id,
    e.related_lunch_break_id,
    e.resolved_at,
    e.details
FROM labor_compliance_events e
JOIN locations l ON l.id = e.location_id
JOIN workers w ON w.id = e.worker_id
WHERE e.detected_at >= date_trunc('month', now()) - interval '1 month'
  AND e.detected_at <  date_trunc('month', now()) + interval '2 months'
  -- AND e.event_type = 'auto_lunch_without_relief'
  -- AND e.jurisdiction_code = 'CO'
  -- AND e.resolved_at IS NULL
ORDER BY e.detected_at DESC;
