-- How visit time relates to worked hours on the same time entry.
-- Visit duration is nested inside the punch window (subset of pay hours).
-- Filter by segment_code to separate distribution vs Car Toys wholesale.

SELECT
    time_entry_id,
    worker_id,
    first_name,
    last_name,
    segment_code,
    location_name,
    punched_in_at,
    punched_out_at,
    worked_hours,
    client_visit_id,
    client_name,
    checked_in_at,
    checked_out_at,
    visit_hours,
    ROUND(visit_share_of_worked_hours::numeric, 4) AS visit_share_of_worked_hours,
    crm_portal_id,
    crm_url
FROM client_visit_time_summary
WHERE punched_out_at IS NOT NULL
  AND checked_out_at IS NOT NULL
  AND punched_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND punched_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND segment_code = 'distribution'
  -- AND segment_code = 'cartoys_wholesale'
ORDER BY punched_in_at, checked_in_at;
