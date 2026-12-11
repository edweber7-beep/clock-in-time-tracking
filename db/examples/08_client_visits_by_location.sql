-- Client visits and visit hours per location / territory (optionally by segment).

SELECT
    location_id,
    location_name,
    segment_code,
    COUNT(*) AS visit_count,
    COUNT(DISTINCT client_id) AS clients_visited,
    COUNT(DISTINCT worker_id) AS workers,
    ROUND(SUM(visit_hours)::numeric, 2) AS total_visit_hours
FROM client_visit_time_summary
WHERE checked_out_at IS NOT NULL
  AND checked_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND checked_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND segment_code = 'distribution'
  -- AND segment_code = 'cartoys_wholesale'
GROUP BY location_id, location_name, segment_code
ORDER BY location_name, segment_code;
