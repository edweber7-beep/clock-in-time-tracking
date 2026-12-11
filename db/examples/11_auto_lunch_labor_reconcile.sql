-- Reconcile each location's auto-lunch policy against its jurisdiction rule set.

SELECT
    location_id,
    location_name,
    labor_jurisdiction_code,
    auto_lunch_enabled,
    auto_lunch_trigger_type,
    auto_lunch_offset_minutes,
    auto_lunch_duration_minutes,
    auto_lunch_is_paid,
    auto_meal_suggest_offset_minutes AS rule_suggest_offset_minutes,
    auto_meal_suggest_duration_minutes AS rule_suggest_duration_minutes,
    reconcile_status,
    confirmation_required,
    unpaid_requires_duty_free_attestation,
    auto_meal_notes,
    legal_confirmation_notes
FROM location_auto_lunch_labor_reconcile
ORDER BY location_name;
