-- Time spent with each customer (client), across workers.
-- Filter by segment_code / crm_portal_id when HubSpot sets live in separate portals.

SELECT
    client_id,
    client_name,
    segment_code,
    segment_label,
    crm_provider,
    crm_portal_id,
    crm_external_id,
    COUNT(*) AS visit_count,
    ROUND(SUM(visit_hours)::numeric, 2) AS total_visit_hours,
    COUNT(DISTINCT worker_id) AS workers
FROM client_visit_time_summary
WHERE checked_out_at IS NOT NULL
  AND checked_in_at >= timestamptz '2026-01-01 00:00:00+00'
  AND checked_in_at <  timestamptz '2026-02-01 00:00:00+00'
  -- AND segment_code = 'distribution'
  -- AND segment_code = 'cartoys_wholesale'
  -- AND crm_portal_id = '12345678'
GROUP BY
    client_id, client_name, segment_code, segment_label,
    crm_provider, crm_portal_id, crm_external_id
ORDER BY total_visit_hours DESC NULLS LAST, client_name;
