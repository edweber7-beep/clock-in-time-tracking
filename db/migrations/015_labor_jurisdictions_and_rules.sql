-- Per-state (jurisdiction) labor rule sets for meal/rest/OT/rounding/retention.
-- Data-driven: jurisdictions and rule values live in tables (no hard-coded states
-- in application logic). Seeded from docs/labor-law-compliance.md research
-- (2025-12-11). NOT legal advice — legal_confirmation_notes flag open questions.
-- Numbered 015 so it does not collide with open PRs using 013/014.

-- ---------------------------------------------------------------------------
-- Jurisdictions (extensible: CO, WA, OR active; UT ready)
-- ---------------------------------------------------------------------------
CREATE TABLE labor_jurisdictions (
    code            text PRIMARY KEY,
    name            text NOT NULL,
    country_code    char(2) NOT NULL DEFAULT 'US',
    is_active       boolean NOT NULL DEFAULT true,
    is_future       boolean NOT NULL DEFAULT false,
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE labor_jurisdictions IS
    'Work jurisdictions (US states). Extensible; rule values live in labor_rule_sets.';

INSERT INTO labor_jurisdictions (code, name, is_active, is_future, notes) VALUES
    ('CO', 'Colorado', true, false, NULL),
    ('WA', 'Washington', true, false, NULL),
    ('OR', 'Oregon', true, false, NULL),
    (
        'UT',
        'Utah',
        true,
        true,
        -- LEGAL CONFIRMATION: UT is a future operating state; adult meal/rest largely
        -- absent — confirm FLSA overlay and minor rules before enforcement.
        'Future operating state (UT-ready). Adult meal/rest not state-mandated; confirm with counsel before enforcement.'
    );

-- ---------------------------------------------------------------------------
-- Rule sets (versioned per jurisdiction; one current row recommended)
-- ---------------------------------------------------------------------------
CREATE TABLE labor_rule_sets (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    jurisdiction_code text NOT NULL REFERENCES labor_jurisdictions (code),
    version_label   text NOT NULL,
    effective_from  date NOT NULL,
    effective_to    date,
    is_current      boolean NOT NULL DEFAULT true,

    -- Meal breaks
    meal_required_after_hours numeric(6, 2),
    meal_min_minutes integer
                    CHECK (meal_min_minutes IS NULL OR meal_min_minutes > 0),
    -- Hours after punch-in for timing windows (null = N/A).
    meal_earliest_start_hours numeric(6, 2),
    meal_latest_start_hours numeric(6, 2),
    meal_complete_before_hours numeric(6, 2),
    meal_min_hours_after_start numeric(6, 2),
    meal_min_hours_before_end numeric(6, 2),
    meal_max_consecutive_hours_without numeric(6, 2),
    -- Alternate timing windows by shift length (e.g. OR ≤7 vs >7). Data-driven JSON.
    meal_timing_windows jsonb NOT NULL DEFAULT '[]'::jsonb,
    meal_unpaid_requires_duty_free boolean NOT NULL DEFAULT true,
    meal_on_duty_must_pay boolean NOT NULL DEFAULT true,
    meal_pay_full_period_if_not_relieved boolean NOT NULL DEFAULT false,
    meal_waiver_allowed boolean NOT NULL DEFAULT false,
    meal_waiver_notes text,
    meal_second_after_hours numeric(6, 2),
    meal_applies_to_adults boolean NOT NULL DEFAULT true,
    meal_applies_to_minors_only boolean NOT NULL DEFAULT false,

    -- Rest breaks
    rest_minutes integer
                    CHECK (rest_minutes IS NULL OR rest_minutes > 0),
    rest_per_hours numeric(6, 2),
    rest_major_fraction_after_hours numeric(6, 2),
    rest_max_hours_without numeric(6, 2),
    rest_paid boolean NOT NULL DEFAULT true,
    rest_waiver_allowed boolean NOT NULL DEFAULT false,
    rest_applies_to_adults boolean NOT NULL DEFAULT true,
    rest_applies_to_minors_only boolean NOT NULL DEFAULT false,

    -- Missed / interrupted break pay (premium / make-up minutes)
    missed_rest_pay_extra_minutes boolean NOT NULL DEFAULT false,
    missed_meal_pay_full_min_minutes boolean NOT NULL DEFAULT false,
    missed_break_premium_notes text,

    -- Overtime
    ot_weekly_threshold_hours numeric(6, 2),
    ot_daily_threshold_hours numeric(6, 2),
    ot_consecutive_hours_threshold numeric(6, 2),
    ot_rate_multiplier numeric(4, 2) NOT NULL DEFAULT 1.5,
    ot_manufacturing_daily_threshold_hours numeric(6, 2),
    ot_notes text,

    -- Rounding
    rounding_mode text NOT NULL DEFAULT 'neutral_only'
                    CHECK (rounding_mode IN (
                        'none',
                        'neutral_only',
                        'nearest_5_or_tenth_or_quarter',
                        'employee_favor_or_period_trueup',
                        'flsa_neutral'
                    )),
    rounding_apply_to_meals_rests boolean NOT NULL DEFAULT false,
    rounding_notes text,

    -- Minors
    minors_enforce_hour_caps boolean NOT NULL DEFAULT false,
    minors_meal_required boolean NOT NULL DEFAULT false,
    minors_rest_required boolean NOT NULL DEFAULT false,
    minors_notes text,

    -- Record retention (years)
    records_retention_years_time numeric(4, 1),
    records_retention_years_payroll numeric(4, 1),
    records_retention_notes text,

    -- Auto-lunch guidance (reconcile against locations.auto_lunch_*)
    auto_meal_suggest_offset_minutes integer NOT NULL DEFAULT 240
                    CHECK (auto_meal_suggest_offset_minutes > 0),
    auto_meal_suggest_duration_minutes integer NOT NULL DEFAULT 30
                    CHECK (auto_meal_suggest_duration_minutes > 0),
    auto_meal_require_confirmation boolean NOT NULL DEFAULT true,
    auto_meal_timing_fits_default_offset boolean NOT NULL DEFAULT false,
    auto_meal_notes text,

    -- Provenance / counsel flags (not product decisions)
    source_notes text NOT NULL,
    legal_confirmation_notes text,

    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT labor_rule_sets_effective_range CHECK (
        effective_to IS NULL OR effective_to >= effective_from
    ),
    CONSTRAINT labor_rule_sets_version_uidx
        UNIQUE (jurisdiction_code, version_label)
);

CREATE UNIQUE INDEX labor_rule_sets_one_current_per_jurisdiction_uidx
    ON labor_rule_sets (jurisdiction_code)
    WHERE is_current;

CREATE INDEX labor_rule_sets_jurisdiction_idx
    ON labor_rule_sets (jurisdiction_code);

COMMENT ON TABLE labor_rule_sets IS
    'Data-driven meal/rest/OT/rounding/retention rules per jurisdiction. Seed is research, not counsel-approved.';
COMMENT ON COLUMN labor_rule_sets.meal_timing_windows IS
    'JSON array of {max_shift_hours, earliest_start_hours, complete_before_hours} profiles.';
COMMENT ON COLUMN labor_rule_sets.legal_confirmation_notes IS
    'Open questions needing legal confirmation — not product decisions.';
COMMENT ON COLUMN labor_rule_sets.auto_meal_timing_fits_default_offset IS
    'Whether +4h/30m auto-lunch timing generally fits this jurisdiction for typical shifts.';

-- ---------------------------------------------------------------------------
-- Seed CO / WA / OR (+ UT-ready) from labor-law-compliance.md
-- ---------------------------------------------------------------------------
INSERT INTO labor_rule_sets (
    jurisdiction_code, version_label, effective_from, is_current,
    meal_required_after_hours, meal_min_minutes,
    meal_earliest_start_hours, meal_latest_start_hours, meal_complete_before_hours,
    meal_min_hours_after_start, meal_min_hours_before_end,
    meal_max_consecutive_hours_without, meal_timing_windows,
    meal_unpaid_requires_duty_free, meal_on_duty_must_pay,
    meal_pay_full_period_if_not_relieved, meal_waiver_allowed, meal_waiver_notes,
    meal_applies_to_adults, meal_applies_to_minors_only,
    rest_minutes, rest_per_hours, rest_major_fraction_after_hours,
    rest_max_hours_without, rest_paid, rest_waiver_allowed,
    rest_applies_to_adults, rest_applies_to_minors_only,
    missed_rest_pay_extra_minutes, missed_meal_pay_full_min_minutes,
    missed_break_premium_notes,
    ot_weekly_threshold_hours, ot_daily_threshold_hours,
    ot_consecutive_hours_threshold, ot_rate_multiplier, ot_notes,
    rounding_mode, rounding_apply_to_meals_rests, rounding_notes,
    minors_enforce_hour_caps, minors_meal_required, minors_rest_required, minors_notes,
    records_retention_years_time, records_retention_years_payroll, records_retention_notes,
    auto_meal_suggest_offset_minutes, auto_meal_suggest_duration_minutes,
    auto_meal_require_confirmation, auto_meal_timing_fits_default_offset, auto_meal_notes,
    source_notes, legal_confirmation_notes
) VALUES
-- Colorado
(
    'CO', '2025-12-research', DATE '2025-12-11', true,
    5.0, 30,
    NULL, NULL, NULL,
    1.0, 1.0,
    NULL, '[]'::jsonb,
    true, true,
    false, false,
    'No general employee waiver of COMPS meal right; impracticality is situational (INFO #4).',
    true, false,
    10, 4.0, 2.0,
    NULL, true, false,
    true, false,
    true, false,
    'Missed rest → extra wages for rest minutes; interrupted/on-duty meal → pay meal time (not CA-style premium hour). INFO #4.',
    40, 12,
    12, 1.5,
    '1.5× for excess of 40/week, 12/day, or 12 consecutive — whichever yields more (COMPS Rule 4).',
    'neutral_only', false,
    'Rounding allowed if it does not systematically undercount (INFO #20A / FLSA).',
    true, true, true,
    'CYEOA hour caps; COMPS meal/rest apply to covered minors. Confirm youth details with counsel.',
    3, 3,
    '≥3 years after wages due (+ pending claims). C.R.S. § 8-4-103(4.5); COMPS Rule 7.',
    240, 30,
    true, true,
    'Default +4h/30m usually OK for typical 8-hr shifts (after 1h, before last hour). Fails some short >5-hr shifts if meal not ≥1h before end. Auto-deduct ≠ proof of meal. Require confirmation.',
    'COMPS Order #40 Rule 5.1/5.2/4; INFO #4, #1, #20A; Colorado Wage Act retention. Research date 2025-12-11 in labor-law-compliance.md.',
    -- LEGAL CONFIRMATION (not decisions):
    'LEGAL CONFIRMATION NEEDED: (1) How rigidly to enforce CO “to the extent practical” 1h-after/1h-before meal window vs scheduling guidance. (2) Consecutive-hour OT interaction with unpaid compliant meals / split shifts (Rule 4.1.5). (3) Multi-state workday choice-of-law. (4) Auto-deduct attestation evidence standard. (5) Outside-sales 80% tracking for hybrid roles. See labor-law-compliance.md §4.'
),
-- Washington
(
    'WA', '2025-12-research', DATE '2025-12-11', true,
    5.0, 30,
    2.0, 5.0, NULL,
    NULL, NULL,
    5.0, '[]'::jsonb,
    true, true,
    true, true,
    'Employee may waive meal by mutual agreement (written recommended); rest cannot be waived (ES.C.6.1).',
    true, false,
    10, 4.0, NULL,
    3.0, true, false,
    true, false,
    true, true,
    'Missed paid rest = additional hours worked (Wingert / Sacred Heart). Interrupted meal → pay meal period + still provide 30 min mealtime. No CA-style hour-of-pay premium in statute.',
    40, NULL,
    NULL, 1.5,
    '1.5× over 40 hours/workweek; no state daily OT for most private employees (RCW 49.46.130).',
    'nearest_5_or_tenth_or_quarter', false,
    'Nearest 5 min / 1/10 / quarter-hour OK if neutral; 7-minute rule for quarter-hour; NO rounding of meal/rest (ES.D.1).',
    true, true, true,
    'Separate minor meal/rest rules (WAC 296-125); adult WAC 296-126-092 does not cover under-18.',
    3, 3,
    '≥3 years (IWA/MWA); WAC 296-126-050; ES.D.1.',
    240, 30,
    true, true,
    'Timing fits WAC 2–5 hour window. Still must be actual break; schedule rests; never round meal/rest; confirmation required.',
    'WAC 296-126-092; L&I meal/rest page; ES.C.6.1; ES.D.1; RCW 49.46.130. Research date 2025-12-11 in labor-law-compliance.md.',
    'LEGAL CONFIRMATION NEEDED: (1) Missed-rest pay rate nuance after Sacred Heart. (2) Health-care/CBA/construction variances. (3) Multi-state workday choice-of-law. (4) Auto-deduct attestation standard. See labor-law-compliance.md §4.'
),
-- Oregon
(
    'OR', '2025-12-research', DATE '2025-12-11', true,
    6.0, 30,
    NULL, NULL, NULL,
    NULL, NULL,
    NULL,
    '[
      {"max_shift_hours": 7, "earliest_start_hours": 2, "complete_before_hours": 5},
      {"min_shift_hours": 7, "earliest_start_hours": 3, "complete_before_hours": 6}
    ]'::jsonb,
    true, true,
    true, true,
    'Waiver ONLY for tipped food/beverage servers on BOLI form conditions — generally out of scope for field service; confirm no analogous path.',
    true, false,
    10, 4.0, 2.0,
    NULL, true, false,
    true, false,
    true, true,
    'Non-relieved meal → pay full 30 minutes. Employer bears burden to show rests provided. No CA-style premium hour.',
    40, NULL,
    NULL, 1.5,
    'Most: 1.5× over 40/week. Manufacturing also daily OT over 10/day (pay greater of daily vs weekly) — use ot_manufacturing_daily_threshold_hours when establishment is manufacturing.',
    'employee_favor_or_period_trueup', false,
    'Must pay all hours worked; rounding only if end-of-period correction or always employee-favorable (BOLI / 2022 Dist. Or.).',
    true, true, true,
    'Youth meal/rest chart + hour/hazard rules via BOLI.',
    2, 3,
    'Time records ≥2 years; payroll ≥3 years (OAR 839-020-0083; ORS 652.750).',
    240, 30,
    true, true,
    'Timing OK for first meal at +4h/30m for both OR windows. Does not replace rests; does not cover 2nd meal at 14+ hrs. Confirmation required.',
    'OAR 839-020-0050; BOLI meals/breaks; ORS 653.261; OAR 839-020-0083. Research date 2025-12-11 in labor-law-compliance.md.',
    'LEGAL CONFIRMATION NEEDED: (1) Current BOLI rounding enforcement after 2022 Dist. Or. decision. (2) How to detect manufacturing establishment for daily OT. (3) Meal waiver scope for non-tipped roles. (4) Multi-state workday choice-of-law. See labor-law-compliance.md §4.'
),
-- Utah (future / ready)
(
    'UT', '2025-12-research', DATE '2025-12-11', true,
    NULL, 30,
    0, NULL, 5.0,
    NULL, NULL,
    NULL, '[]'::jsonb,
    true, true,
    false, false,
    'Adults: no state-required meal. Minors: ≥30 min meal no later than 5 hours after start (R610-2-3).',
    false, true,
    10, 4.0, NULL,
    3.0, true, false,
    false, true,
    false, false,
    'Adults: policy/FLSA. Minors: unpaid required meal/rest is a violation; pay duty time. No CA-style premium.',
    40, NULL,
    NULL, 1.5,
    'No state overtime law; FLSA 40/week at 1.5× for nonexempt.',
    'flsa_neutral', false,
    'Follow FLSA rounding if used (29 CFR 785.48); no stricter state rounding statute found.',
    true, true, true,
    'Minors: meal within first 5 hrs; 10-min rest / 4 hrs; no >3 consecutive hrs without rest (R610-2-3).',
    1, 3,
    'State: time & wage ≥1 year for hourly/daily (§ 34-28-10). Prefer FLSA 3 years for OT defense (business recommendation, not a legal conclusion).',
    240, 30,
    true, true,
    'Adults: timing N/A — only deduct if policy + actual relief. Minors: +4h fits within first 5 hours. Confirmation required.',
    'UALD Wage Claim overview; Utah Code § 34-28; R610-2-3; FLSA overlays. Research date 2025-12-11 in labor-law-compliance.md.',
    'LEGAL CONFIRMATION NEEDED: (1) Sole reliance on FLSA for private-sector travel/OT. (2) Utah record-access requirements vs best practice. (3) Retention vs litigation hold (prefer longest of state + FLSA + SOL). (4) Multi-state workday choice-of-law. See labor-law-compliance.md §4.'
);

-- Manufacturing daily OT helper for OR (nullable column already set null above;
-- document via update so engines can read a dedicated value when flagged).
UPDATE labor_rule_sets
SET ot_manufacturing_daily_threshold_hours = 10
WHERE jurisdiction_code = 'OR' AND version_label = '2025-12-research';

-- ---------------------------------------------------------------------------
-- Locations assigned a jurisdiction
-- ---------------------------------------------------------------------------
ALTER TABLE locations
    ADD COLUMN labor_jurisdiction_code text
        REFERENCES labor_jurisdictions (code);

CREATE INDEX locations_labor_jurisdiction_idx
    ON locations (labor_jurisdiction_code);

COMMENT ON COLUMN locations.labor_jurisdiction_code IS
    'Work jurisdiction for break/OT/rounding rules (FK labor_jurisdictions).';

-- ---------------------------------------------------------------------------
-- Compliance events / violations
-- ---------------------------------------------------------------------------
CREATE TABLE labor_compliance_events (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id       uuid NOT NULL REFERENCES workers (id),
    time_entry_id   uuid NOT NULL REFERENCES time_entries (id),
    location_id     uuid NOT NULL REFERENCES locations (id),
    jurisdiction_code text NOT NULL REFERENCES labor_jurisdictions (code),
    rule_set_id     uuid REFERENCES labor_rule_sets (id),
    event_type      text NOT NULL
                    CHECK (event_type IN (
                        'missed_meal',
                        'late_meal',
                        'missed_rest',
                        'auto_lunch_without_relief',
                        'interrupted_meal',
                        'meal_window_violation',
                        'other'
                    )),
    severity        text NOT NULL DEFAULT 'violation'
                    CHECK (severity IN ('info', 'warning', 'violation')),
    detected_at     timestamptz NOT NULL DEFAULT now(),
    related_lunch_break_id uuid REFERENCES lunch_breaks (id) ON DELETE SET NULL,
    details         jsonb NOT NULL DEFAULT '{}'::jsonb,
    resolved_at     timestamptz,
    resolution_notes text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT labor_compliance_events_resolved CHECK (
        resolved_at IS NULL OR resolved_at >= detected_at
    )
);

CREATE INDEX labor_compliance_events_location_detected_idx
    ON labor_compliance_events (location_id, detected_at);
CREATE INDEX labor_compliance_events_worker_detected_idx
    ON labor_compliance_events (worker_id, detected_at);
CREATE INDEX labor_compliance_events_time_entry_idx
    ON labor_compliance_events (time_entry_id);
CREATE INDEX labor_compliance_events_type_idx
    ON labor_compliance_events (event_type, detected_at);
CREATE INDEX labor_compliance_events_open_idx
    ON labor_compliance_events (location_id, event_type)
    WHERE resolved_at IS NULL;

COMMENT ON TABLE labor_compliance_events IS
    'Detected break/OT policy events (missed/late meal, missed rest, auto-lunch without relief).';
COMMENT ON COLUMN labor_compliance_events.event_type IS
    'missed_meal | late_meal | missed_rest | auto_lunch_without_relief | interrupted_meal | meal_window_violation | other';

-- ---------------------------------------------------------------------------
-- Reconcile location auto-lunch policy against jurisdiction rule set
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW location_auto_lunch_labor_reconcile AS
SELECT
    l.id AS location_id,
    l.name AS location_name,
    l.labor_jurisdiction_code,
    j.name AS jurisdiction_name,
    j.is_future AS jurisdiction_is_future,
    l.auto_lunch_enabled,
    l.auto_lunch_trigger_type,
    l.auto_lunch_offset_minutes,
    l.auto_lunch_duration_minutes,
    l.auto_lunch_is_paid,
    rs.id AS rule_set_id,
    rs.version_label AS rule_set_version,
    rs.meal_required_after_hours,
    rs.meal_min_minutes,
    rs.meal_earliest_start_hours,
    rs.meal_latest_start_hours,
    rs.meal_complete_before_hours,
    rs.meal_min_hours_after_start,
    rs.meal_min_hours_before_end,
    rs.meal_timing_windows,
    rs.meal_unpaid_requires_duty_free,
    rs.auto_meal_suggest_offset_minutes,
    rs.auto_meal_suggest_duration_minutes,
    rs.auto_meal_require_confirmation,
    rs.auto_meal_timing_fits_default_offset,
    rs.auto_meal_notes,
    rs.legal_confirmation_notes,
    CASE
        WHEN l.labor_jurisdiction_code IS NULL THEN 'no_jurisdiction'
        WHEN rs.id IS NULL THEN 'no_current_rule_set'
        WHEN NOT l.auto_lunch_enabled THEN 'auto_lunch_off'
        WHEN l.auto_lunch_trigger_type = 'offset_from_shift_start'
             AND l.auto_lunch_offset_minutes = rs.auto_meal_suggest_offset_minutes
             AND l.auto_lunch_duration_minutes = rs.auto_meal_suggest_duration_minutes
             AND rs.auto_meal_timing_fits_default_offset
            THEN 'aligned_default_offset'
        WHEN l.auto_lunch_trigger_type = 'scheduled_time'
            THEN 'scheduled_time_review'
        ELSE 'review_required'
    END AS reconcile_status,
    CASE
        WHEN l.auto_lunch_enabled
             AND COALESCE(rs.auto_meal_require_confirmation, true)
            THEN true
        ELSE false
    END AS confirmation_required,
    CASE
        WHEN l.auto_lunch_enabled
             AND NOT l.auto_lunch_is_paid
             AND COALESCE(rs.meal_unpaid_requires_duty_free, true)
            THEN true
        ELSE false
    END AS unpaid_requires_duty_free_attestation
FROM locations l
LEFT JOIN labor_jurisdictions j ON j.code = l.labor_jurisdiction_code
LEFT JOIN labor_rule_sets rs
    ON rs.jurisdiction_code = l.labor_jurisdiction_code
   AND rs.is_current;

COMMENT ON VIEW location_auto_lunch_labor_reconcile IS
    'Compares locations.auto_lunch_* to the current labor_rule_sets for the location jurisdiction.';
