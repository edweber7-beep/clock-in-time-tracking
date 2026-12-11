-- Current labor rule sets by jurisdiction (data-driven; no hard-coded states).

SELECT
    j.code AS jurisdiction_code,
    j.name AS jurisdiction_name,
    j.is_future,
    rs.version_label,
    rs.effective_from,
    rs.meal_required_after_hours,
    rs.meal_min_minutes,
    rs.meal_earliest_start_hours,
    rs.meal_latest_start_hours,
    rs.rest_minutes,
    rs.rest_per_hours,
    rs.ot_weekly_threshold_hours,
    rs.ot_daily_threshold_hours,
    rs.ot_consecutive_hours_threshold,
    rs.rounding_mode,
    rs.records_retention_years_time,
    rs.records_retention_years_payroll,
    rs.auto_meal_suggest_offset_minutes,
    rs.auto_meal_timing_fits_default_offset,
    rs.legal_confirmation_notes
FROM labor_jurisdictions j
LEFT JOIN labor_rule_sets rs
    ON rs.jurisdiction_code = j.code
   AND rs.is_current
WHERE j.is_active
ORDER BY j.code;
