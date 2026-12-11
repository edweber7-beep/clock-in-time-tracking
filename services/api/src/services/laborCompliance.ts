import type { Db } from "../db/pool.js";

export type LaborRuleSet = {
  id: string;
  jurisdiction_code: string;
  version_label: string;
  meal_required_after_hours: number | null;
  meal_min_minutes: number | null;
  meal_earliest_start_hours: number | null;
  meal_latest_start_hours: number | null;
  meal_complete_before_hours: number | null;
  meal_min_hours_after_start: number | null;
  meal_min_hours_before_end: number | null;
  meal_max_consecutive_hours_without: number | null;
  meal_timing_windows: unknown;
  meal_unpaid_requires_duty_free: boolean;
  meal_on_duty_must_pay: boolean;
  meal_pay_full_period_if_not_relieved: boolean;
  meal_applies_to_adults: boolean;
  meal_applies_to_minors_only: boolean;
  rest_minutes: number | null;
  rest_per_hours: number | null;
  rest_major_fraction_after_hours: number | null;
  rest_max_hours_without: number | null;
  rest_paid: boolean;
  missed_rest_pay_extra_minutes: boolean;
  missed_meal_pay_full_min_minutes: boolean;
  ot_weekly_threshold_hours: number | null;
  ot_daily_threshold_hours: number | null;
  ot_consecutive_hours_threshold: number | null;
  ot_rate_multiplier: number;
  ot_manufacturing_daily_threshold_hours: number | null;
  ot_notes: string | null;
  auto_meal_suggest_offset_minutes: number;
  auto_meal_suggest_duration_minutes: number;
  auto_meal_require_confirmation: boolean;
  auto_meal_timing_fits_default_offset: boolean;
  auto_meal_notes: string | null;
  legal_confirmation_notes: string | null;
};

export type ComplianceEventType =
  | "missed_meal"
  | "late_meal"
  | "missed_rest"
  | "auto_lunch_without_relief"
  | "interrupted_meal"
  | "meal_window_violation"
  | "other";

export type ComplianceSeverity = "info" | "warning" | "violation";

export async function getCurrentRuleSetForLocation(
  db: Db,
  locationId: string,
): Promise<{
  jurisdictionCode: string | null;
  ruleSet: LaborRuleSet | null;
} | null> {
  const { rows } = await db.query<{
    labor_jurisdiction_code: string | null;
  }>(`SELECT labor_jurisdiction_code FROM locations WHERE id = $1`, [
    locationId,
  ]);
  if (!rows[0]) return null;

  const jurisdictionCode = rows[0].labor_jurisdiction_code;
  if (!jurisdictionCode) {
    return { jurisdictionCode: null, ruleSet: null };
  }

  const rule = await db.query<LaborRuleSet>(
    `SELECT *
     FROM labor_rule_sets
     WHERE jurisdiction_code = $1 AND is_current = true
     LIMIT 1`,
    [jurisdictionCode],
  );

  return {
    jurisdictionCode,
    ruleSet: rule.rows[0] ?? null,
  };
}

export async function recordComplianceEvent(
  db: Db,
  input: {
    workerId: string;
    timeEntryId: string;
    locationId: string;
    jurisdictionCode: string;
    ruleSetId: string | null;
    eventType: ComplianceEventType;
    severity?: ComplianceSeverity;
    relatedLunchBreakId?: string | null;
    details?: Record<string, unknown>;
    detectedAt?: Date;
  },
): Promise<string> {
  // Avoid duplicate open events of the same type for the same time entry.
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM labor_compliance_events
     WHERE time_entry_id = $1
       AND event_type = $2
       AND resolved_at IS NULL
     LIMIT 1`,
    [input.timeEntryId, input.eventType],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO labor_compliance_events (
       worker_id, time_entry_id, location_id, jurisdiction_code, rule_set_id,
       event_type, severity, detected_at, related_lunch_break_id, details
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
     RETURNING id`,
    [
      input.workerId,
      input.timeEntryId,
      input.locationId,
      input.jurisdictionCode,
      input.ruleSetId,
      input.eventType,
      input.severity ?? "violation",
      (input.detectedAt ?? new Date()).toISOString(),
      input.relatedLunchBreakId ?? null,
      JSON.stringify(input.details ?? {}),
    ],
  );
  return rows[0].id;
}

function num(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Evaluate a closed (or closing) time entry against the location's current
 * labor rule set. All thresholds come from labor_rule_sets — no hard-coded
 * state values.
 */
export async function recordDutyFreeAttestation(
  db: Db,
  input: {
    workerId: string;
    timeEntryId: string;
    locationId: string;
    jurisdictionCode: string;
    ruleSetId: string | null;
    lunchBreakId: string;
  },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO labor_compliance_events (
       worker_id, time_entry_id, location_id, jurisdiction_code, rule_set_id,
       event_type, severity, related_lunch_break_id, details, resolved_at, resolution_notes
     ) VALUES (
       $1,$2,$3,$4,$5,'other','info',$6,
       '{"kind":"duty_free_attestation"}'::jsonb,
       now(), 'Worker attested duty-free meal relief'
     )
     RETURNING id`,
    [
      input.workerId,
      input.timeEntryId,
      input.locationId,
      input.jurisdictionCode,
      input.ruleSetId,
      input.lunchBreakId,
    ],
  );
  return rows[0].id;
}

async function lunchHasDutyFreeAttestation(
  db: Db,
  lunchBreakId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM labor_compliance_events
     WHERE related_lunch_break_id = $1
       AND event_type = 'other'
       AND details->>'kind' = 'duty_free_attestation'
     LIMIT 1`,
    [lunchBreakId],
  );
  return rows.length > 0;
}

export async function evaluateTimeEntryCompliance(
  db: Db,
  timeEntryId: string,
  options: { now?: Date; includeMissedRest?: boolean } = {},
): Promise<{ recorded: string[] }> {
  const now = options.now ?? new Date();
  const recorded: string[] = [];

  const { rows: entries } = await db.query<{
    id: string;
    worker_id: string;
    location_id: string;
    punched_in_at: Date;
    punched_out_at: Date | null;
  }>(
    `SELECT id, worker_id, location_id, punched_in_at, punched_out_at
     FROM time_entries WHERE id = $1`,
    [timeEntryId],
  );
  const entry = entries[0];
  if (!entry) return { recorded };

  const ctx = await getCurrentRuleSetForLocation(db, entry.location_id);
  if (!ctx?.jurisdictionCode || !ctx.ruleSet) return { recorded };

  const rs = ctx.ruleSet;
  const end = entry.punched_out_at ? new Date(entry.punched_out_at) : now;
  const start = new Date(entry.punched_in_at);
  const workedHours =
    (end.getTime() - start.getTime()) / (1000 * 60 * 60);

  const { rows: lunches } = await db.query<{
    id: string;
    started_at: Date;
    ended_at: Date | null;
    is_paid: boolean;
    started_source: string;
    ended_source: string | null;
  }>(
    `SELECT id, started_at, ended_at, is_paid, started_source, ended_source
     FROM lunch_breaks
     WHERE time_entry_id = $1
     ORDER BY started_at`,
    [timeEntryId],
  );

  const mealRequiredAfter = num(rs.meal_required_after_hours);
  const appliesMeal =
    rs.meal_applies_to_adults || rs.meal_applies_to_minors_only;

  if (appliesMeal && mealRequiredAfter != null && workedHours > mealRequiredAfter) {
    if (lunches.length === 0) {
      recorded.push(
        await recordComplianceEvent(db, {
          workerId: entry.worker_id,
          timeEntryId: entry.id,
          locationId: entry.location_id,
          jurisdictionCode: ctx.jurisdictionCode,
          ruleSetId: rs.id,
          eventType: "missed_meal",
          details: {
            workedHours,
            mealRequiredAfterHours: mealRequiredAfter,
            mealMinMinutes: num(rs.meal_min_minutes),
            ruleSetVersion: rs.version_label,
          },
          detectedAt: now,
        }),
      );
    } else {
      const first = lunches[0];
      const mealStartHours =
        (new Date(first.started_at).getTime() - start.getTime()) /
        (1000 * 60 * 60);

      const latestStart = num(rs.meal_latest_start_hours);
      const maxConsecutive = num(rs.meal_max_consecutive_hours_without);
      const minAfterStart = num(rs.meal_min_hours_after_start);

      if (latestStart != null && mealStartHours > latestStart) {
        recorded.push(
          await recordComplianceEvent(db, {
            workerId: entry.worker_id,
            timeEntryId: entry.id,
            locationId: entry.location_id,
            jurisdictionCode: ctx.jurisdictionCode,
            ruleSetId: rs.id,
            eventType: "late_meal",
            relatedLunchBreakId: first.id,
            details: {
              mealStartHours,
              mealLatestStartHours: latestStart,
              ruleSetVersion: rs.version_label,
            },
            detectedAt: now,
          }),
        );
      }

      if (maxConsecutive != null && mealStartHours > maxConsecutive) {
        recorded.push(
          await recordComplianceEvent(db, {
            workerId: entry.worker_id,
            timeEntryId: entry.id,
            locationId: entry.location_id,
            jurisdictionCode: ctx.jurisdictionCode,
            ruleSetId: rs.id,
            eventType: "meal_window_violation",
            relatedLunchBreakId: first.id,
            severity: "violation",
            details: {
              mealStartHours,
              mealMaxConsecutiveHoursWithout: maxConsecutive,
              ruleSetVersion: rs.version_label,
            },
            detectedAt: now,
          }),
        );
      }

      if (minAfterStart != null && mealStartHours < minAfterStart) {
        recorded.push(
          await recordComplianceEvent(db, {
            workerId: entry.worker_id,
            timeEntryId: entry.id,
            locationId: entry.location_id,
            jurisdictionCode: ctx.jurisdictionCode,
            ruleSetId: rs.id,
            eventType: "meal_window_violation",
            relatedLunchBreakId: first.id,
            severity: "warning",
            details: {
              mealStartHours,
              mealMinHoursAfterStart: minAfterStart,
              ruleSetVersion: rs.version_label,
            },
            detectedAt: now,
          }),
        );
      }

      // Auto lunch without duty-free relief attestation (unpaid + rule requires it).
      for (const lunch of lunches) {
        if (
          lunch.started_source === "auto" &&
          !lunch.is_paid &&
          rs.meal_unpaid_requires_duty_free &&
          rs.auto_meal_require_confirmation &&
          !(await lunchHasDutyFreeAttestation(db, lunch.id))
        ) {
          recorded.push(
            await recordComplianceEvent(db, {
              workerId: entry.worker_id,
              timeEntryId: entry.id,
              locationId: entry.location_id,
              jurisdictionCode: ctx.jurisdictionCode,
              ruleSetId: rs.id,
              eventType: "auto_lunch_without_relief",
              relatedLunchBreakId: lunch.id,
              severity: "warning",
              details: {
                reason:
                  "Unpaid auto lunch requires duty-free confirmation per rule set",
                autoMealRequireConfirmation: rs.auto_meal_require_confirmation,
                mealUnpaidRequiresDutyFree: rs.meal_unpaid_requires_duty_free,
                ruleSetVersion: rs.version_label,
              },
              detectedAt: now,
            }),
          );
        }
      }
    }
  }

  // Missed rest: opt-in until rest breaks are first-class entities.
  // Thresholds still come only from labor_rule_sets.
  if (!options.includeMissedRest) return { recorded };

  const restPerHours = num(rs.rest_per_hours);
  const restMinutes = num(rs.rest_minutes);
  const appliesRest = rs.rest_paid || restPerHours != null;
  if (
    appliesRest &&
    restPerHours != null &&
    restMinutes != null &&
    restPerHours > 0
  ) {
    let requiredRests = Math.floor(workedHours / restPerHours);
    const majorFraction = num(rs.rest_major_fraction_after_hours);
    if (
      majorFraction != null &&
      workedHours % restPerHours > majorFraction
    ) {
      // major fraction of a rest period → count an additional rest
      // (CO/OR style: major fraction >2 hrs of a 4-hr segment)
    }
    // Simpler: number of full rest_per_hours blocks in the shift.
    // If major-fraction threshold is set and remainder exceeds it, add one.
    const remainder = workedHours % restPerHours;
    if (majorFraction != null && remainder > majorFraction) {
      requiredRests += 1;
    }
    // Rest breaks are not tracked as first-class rows yet; flag when required
    // rests > 0 and no rest attestation exists in compliance details for this entry.
    if (requiredRests > 0) {
      const { rows: restTaken } = await db.query<{ id: string }>(
        `SELECT id FROM labor_compliance_events
         WHERE time_entry_id = $1
           AND event_type = 'other'
           AND details->>'kind' = 'rest_taken'
         LIMIT 1`,
        [timeEntryId],
      );
      if (!restTaken[0]) {
        recorded.push(
          await recordComplianceEvent(db, {
            workerId: entry.worker_id,
            timeEntryId: entry.id,
            locationId: entry.location_id,
            jurisdictionCode: ctx.jurisdictionCode,
            ruleSetId: rs.id,
            eventType: "missed_rest",
            details: {
              workedHours,
              requiredRests,
              restMinutes,
              restPerHours,
              missedRestPayExtraMinutes: rs.missed_rest_pay_extra_minutes,
              ruleSetVersion: rs.version_label,
            },
            detectedAt: now,
          }),
        );
      }
    }
  }

  return { recorded };
}

/**
 * Validate a location's auto-lunch settings against its current labor rule set.
 * Returns data-driven guidance; does not hard-code state values.
 */
export async function checkAutoLunchAgainstRuleSet(
  db: Db,
  locationId: string,
): Promise<{
  jurisdictionCode: string | null;
  ruleSetId: string | null;
  reconcileStatus: string;
  confirmationRequired: boolean;
  unpaidRequiresDutyFreeAttestation: boolean;
  timingFits: boolean | null;
  suggestedOffsetMinutes: number | null;
  suggestedDurationMinutes: number | null;
  autoMealNotes: string | null;
  legalConfirmationNotes: string | null;
  overtime: {
    weeklyThresholdHours: number | null;
    dailyThresholdHours: number | null;
    consecutiveHoursThreshold: number | null;
    rateMultiplier: number | null;
    manufacturingDailyThresholdHours: number | null;
  } | null;
}> {
  const { rows } = await db.query<{
    labor_jurisdiction_code: string | null;
    reconcile_status: string;
    confirmation_required: boolean;
    unpaid_requires_duty_free_attestation: boolean;
    rule_set_id: string | null;
    auto_meal_suggest_offset_minutes: number | null;
    auto_meal_suggest_duration_minutes: number | null;
    auto_meal_timing_fits_default_offset: boolean | null;
    auto_meal_notes: string | null;
    legal_confirmation_notes: string | null;
    ot_weekly_threshold_hours: number | null;
    ot_daily_threshold_hours: number | null;
    ot_consecutive_hours_threshold: number | null;
    ot_rate_multiplier: number | null;
    ot_manufacturing_daily_threshold_hours: number | null;
  }>(
    `SELECT
       r.labor_jurisdiction_code,
       r.reconcile_status,
       r.confirmation_required,
       r.unpaid_requires_duty_free_attestation,
       r.rule_set_id,
       r.auto_meal_suggest_offset_minutes,
       r.auto_meal_suggest_duration_minutes,
       r.auto_meal_timing_fits_default_offset,
       r.auto_meal_notes,
       r.legal_confirmation_notes,
       rs.ot_weekly_threshold_hours,
       rs.ot_daily_threshold_hours,
       rs.ot_consecutive_hours_threshold,
       rs.ot_rate_multiplier,
       rs.ot_manufacturing_daily_threshold_hours
     FROM location_auto_lunch_labor_reconcile r
     LEFT JOIN labor_rule_sets rs ON rs.id = r.rule_set_id
     WHERE r.location_id = $1`,
    [locationId],
  );

  const row = rows[0];
  if (!row) {
    return {
      jurisdictionCode: null,
      ruleSetId: null,
      reconcileStatus: "unknown",
      confirmationRequired: true,
      unpaidRequiresDutyFreeAttestation: true,
      timingFits: null,
      suggestedOffsetMinutes: null,
      suggestedDurationMinutes: null,
      autoMealNotes: null,
      legalConfirmationNotes: null,
      overtime: null,
    };
  }

  return {
    jurisdictionCode: row.labor_jurisdiction_code,
    ruleSetId: row.rule_set_id,
    reconcileStatus: row.reconcile_status,
    confirmationRequired: row.confirmation_required,
    unpaidRequiresDutyFreeAttestation:
      row.unpaid_requires_duty_free_attestation,
    timingFits: row.auto_meal_timing_fits_default_offset,
    suggestedOffsetMinutes: num(row.auto_meal_suggest_offset_minutes),
    suggestedDurationMinutes: num(row.auto_meal_suggest_duration_minutes),
    autoMealNotes: row.auto_meal_notes,
    legalConfirmationNotes: row.legal_confirmation_notes,
    overtime: row.rule_set_id
      ? {
          weeklyThresholdHours: num(row.ot_weekly_threshold_hours),
          dailyThresholdHours: num(row.ot_daily_threshold_hours),
          consecutiveHoursThreshold: num(row.ot_consecutive_hours_threshold),
          rateMultiplier: num(row.ot_rate_multiplier),
          manufacturingDailyThresholdHours: num(
            row.ot_manufacturing_daily_threshold_hours,
          ),
        }
      : null,
  };
}

export function mapOvertimeThresholds(rs: LaborRuleSet) {
  return {
    jurisdictionCode: rs.jurisdiction_code,
    ruleSetId: rs.id,
    versionLabel: rs.version_label,
    weeklyThresholdHours: num(rs.ot_weekly_threshold_hours),
    dailyThresholdHours: num(rs.ot_daily_threshold_hours),
    consecutiveHoursThreshold: num(rs.ot_consecutive_hours_threshold),
    rateMultiplier: num(rs.ot_rate_multiplier) ?? 1.5,
    manufacturingDailyThresholdHours: num(
      rs.ot_manufacturing_daily_threshold_hours,
    ),
    notes: rs.ot_notes,
  };
}

export function hubspotRecordUrl(
  portalId: string | null,
  externalId: string | null,
  storedUrl: string | null,
): string | null {
  if (storedUrl) return storedUrl;
  if (portalId && externalId) {
    // Generic HubSpot company/contact deep link; apps may prefer stored crm_url.
    return `https://app.hubspot.com/contacts/${portalId}/record/0-2/${externalId}`;
  }
  return null;
}
