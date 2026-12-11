-- Client visit time with customers, per worker.
-- Visit hours are a subset of the linked time entry (not additional pay).
-- Filter by segment_code: 'distribution' | 'cartoys_wholesale' (or later codes).

SELECT
    worker_id,
    first_name,
    last_name,
    segment_code,
    COUNT(*) AS visit_count,
    COUNT(*) FILTER (WHERE checked_out_at IS NULL) AS open_visits,
    ROUND(SUM(visit_hours)::numeric, 2) AS total_visit_hours,
    ROUND(SUM(worked_hours)::numeric, 2) AS linked_worked_hours_sum
FROM client_visit_time_summary
WHERE checked_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND checked_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND segment_code = 'distribution'
  -- AND segment_code = 'cartoys_wholesale'
GROUP BY worker_id, first_name, last_name, segment_code
ORDER BY last_name, first_name, segment_code;
