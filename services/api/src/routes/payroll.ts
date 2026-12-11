import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { notFound } from "../errors.js";
import { requireAuth, requireScope } from "../middleware/auth.js";
import {
  checkAutoLunchAgainstRuleSet,
  evaluateTimeEntryCompliance,
  hubspotRecordUrl,
  mapOvertimeThresholds,
} from "../services/laborCompliance.js";

/**
 * Versioned payroll-facing API under /v1.
 * Auth: admin JWT or API key with payroll:read scope.
 */
export const payrollRouter = Router();

const rangeSchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  locationId: z.string().uuid().optional(),
  workerId: z.string().uuid().optional(),
});

const visitRangeSchema = rangeSchema.extend({
  clientId: z.string().uuid().optional(),
  segmentCode: z.string().optional(),
  groupBy: z
    .enum(["worker", "client", "segment", "location"])
    .optional()
    .default("worker"),
});

payrollRouter.use(requireAuth("admin", "api_key"), requireScope("payroll:read"));

payrollRouter.get("/hours", async (req, res, next) => {
  try {
    const q = rangeSchema.parse(req.query);
    const { rows } = await pool.query(
      `SELECT
          l.id AS location_id,
          l.name AS location_name,
          l.location_type,
          te.worker_id,
          w.first_name,
          w.last_name,
          w.external_payroll_id,
          te.id AS time_entry_id,
          te.punched_in_at,
          te.punched_out_at,
          te.punch_in_geofence_result,
          te.punch_out_geofence_result,
          EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
              AS gross_hours,
          COALESCE(SUM(
              CASE
                  WHEN lb.is_paid THEN 0
                  WHEN lb.ended_at IS NULL THEN 0
                  ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
              END
          ), 0) AS unpaid_lunch_hours,
          EXTRACT(EPOCH FROM (te.punched_out_at - te.punched_in_at)) / 3600.0
              - COALESCE(SUM(
                  CASE
                      WHEN lb.is_paid THEN 0
                      WHEN lb.ended_at IS NULL THEN 0
                      ELSE EXTRACT(EPOCH FROM (lb.ended_at - lb.started_at)) / 3600.0
                  END
              ), 0) AS net_hours
       FROM time_entries te
       JOIN locations l ON l.id = te.location_id
       JOIN workers w ON w.id = te.worker_id
       LEFT JOIN lunch_breaks lb ON lb.time_entry_id = te.id
       WHERE te.punched_out_at IS NOT NULL
         AND te.punched_in_at >= $1::timestamptz
         AND te.punched_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR te.location_id = $3)
         AND ($4::uuid IS NULL OR te.worker_id = $4)
       GROUP BY
          l.id, l.name, l.location_type,
          te.worker_id, w.first_name, w.last_name, w.external_payroll_id,
          te.id, te.punched_in_at, te.punched_out_at,
          te.punch_in_geofence_result, te.punch_out_geofence_result
       ORDER BY l.name, te.punched_in_at`,
      [q.from, q.to, q.locationId ?? null, q.workerId ?? null],
    );

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      locationId: q.locationId ?? null,
      hours: rows.map((r) => ({
        locationId: r.location_id,
        locationName: r.location_name,
        locationType: r.location_type,
        workerId: r.worker_id,
        firstName: r.first_name,
        lastName: r.last_name,
        externalPayrollId: r.external_payroll_id,
        timeEntryId: r.time_entry_id,
        punchedInAt: r.punched_in_at,
        punchedOutAt: r.punched_out_at,
        punchInGeofenceResult: r.punch_in_geofence_result,
        punchOutGeofenceResult: r.punch_out_geofence_result,
        grossHours: Number(r.gross_hours),
        unpaidLunchHours: Number(r.unpaid_lunch_hours),
        netHours: Number(r.net_hours),
      })),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.get("/vehicle-productivity", async (req, res, next) => {
  try {
    const q = rangeSchema.parse(req.query);
    const { rows } = await pool.query(
      `SELECT
          te.id AS time_entry_id,
          te.location_id,
          l.name AS location_name,
          te.worker_id,
          w.first_name,
          w.last_name,
          w.external_payroll_id,
          te.punched_in_at,
          te.punched_out_at,
          vs.id AS vehicle_session_id,
          vs.vehicle_identifier,
          vs.checked_in_at,
          vs.checked_out_at,
          vpm.id AS metric_id,
          vpm.metric_key,
          vpm.metric_value,
          vpm.unit,
          vpm.attributable_work_seconds
       FROM time_entries te
       JOIN locations l ON l.id = te.location_id
       JOIN workers w ON w.id = te.worker_id
       JOIN vehicle_productivity_metrics vpm ON vpm.time_entry_id = te.id
       JOIN vehicle_sessions vs ON vs.id = vpm.vehicle_session_id
       WHERE te.punched_in_at >= $1::timestamptz
         AND te.punched_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR te.location_id = $3)
         AND ($4::uuid IS NULL OR te.worker_id = $4)
       ORDER BY te.punched_in_at, vs.vehicle_identifier, vpm.metric_key`,
      [q.from, q.to, q.locationId ?? null, q.workerId ?? null],
    );

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      locationId: q.locationId ?? null,
      metrics: rows.map((r) => ({
        timeEntryId: r.time_entry_id,
        locationId: r.location_id,
        locationName: r.location_name,
        workerId: r.worker_id,
        firstName: r.first_name,
        lastName: r.last_name,
        externalPayrollId: r.external_payroll_id,
        punchedInAt: r.punched_in_at,
        punchedOutAt: r.punched_out_at,
        vehicleSessionId: r.vehicle_session_id,
        vehicleIdentifier: r.vehicle_identifier,
        checkedInAt: r.checked_in_at,
        checkedOutAt: r.checked_out_at,
        metricId: r.metric_id,
        metricKey: r.metric_key,
        metricValue: Number(r.metric_value),
        unit: r.unit,
        attributableWorkSeconds: r.attributable_work_seconds,
      })),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.get("/time-entries/:timeEntryId/lunches", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT lb.*, te.location_id, te.worker_id
       FROM lunch_breaks lb
       JOIN time_entries te ON te.id = lb.time_entry_id
       WHERE lb.time_entry_id = $1
       ORDER BY lb.started_at`,
      [req.params.timeEntryId],
    );
    res.json({
      apiVersion: "v1",
      lunchBreaks: rows.map((r) => ({
        id: r.id,
        timeEntryId: r.time_entry_id,
        locationId: r.location_id,
        workerId: r.worker_id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        isPaid: r.is_paid,
        startedSource: r.started_source,
        endedSource: r.ended_source,
        scheduledEndAt: r.scheduled_end_at,
        endedEarly: r.ended_early,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Visit time with customers — filterable per worker, client, segment, location.
 * Visit hours are a subset of worked hours (not additional pay).
 */
payrollRouter.get("/visits", async (req, res, next) => {
  try {
    const q = visitRangeSchema.parse(req.query);
    const { rows } = await pool.query(
      `SELECT *
       FROM client_visit_time_summary
       WHERE checked_in_at >= $1::timestamptz
         AND checked_in_at < $2::timestamptz
         AND ($3::uuid IS NULL OR location_id = $3)
         AND ($4::uuid IS NULL OR worker_id = $4)
         AND ($5::uuid IS NULL OR client_id = $5)
         AND ($6::text IS NULL OR segment_code = $6)
       ORDER BY checked_in_at`,
      [
        q.from,
        q.to,
        q.locationId ?? null,
        q.workerId ?? null,
        q.clientId ?? null,
        q.segmentCode ?? null,
      ],
    );

    const visits = rows.map((r) => ({
      visitId: r.client_visit_id,
      workerId: r.worker_id,
      firstName: r.first_name,
      lastName: r.last_name,
      clientId: r.client_id,
      clientName: r.client_name,
      segmentCode: r.segment_code,
      segmentLabel: r.segment_label,
      locationId: r.location_id,
      locationName: r.location_name,
      timeEntryId: r.time_entry_id,
      checkedInAt: r.checked_in_at,
      checkedOutAt: r.checked_out_at,
      visitHours: r.visit_hours != null ? Number(r.visit_hours) : null,
      workedHours: r.worked_hours != null ? Number(r.worked_hours) : null,
      visitShareOfWorkedHours:
        r.visit_share_of_worked_hours != null
          ? Number(r.visit_share_of_worked_hours)
          : null,
      geofenceVerified: r.geofence_verified,
      source: r.source,
      outcome: r.outcome,
      crmPortalId: r.crm_portal_id,
      crmExternalId: r.crm_external_id,
      crmUrl: hubspotRecordUrl(r.crm_portal_id, r.crm_external_id, r.crm_url),
    }));

    type Agg = {
      key: string;
      label: string;
      visitCount: number;
      totalVisitHours: number;
      openVisits: number;
    };
    const aggregates = new Map<string, Agg>();
    for (const v of visits) {
      let key: string;
      let label: string;
      switch (q.groupBy) {
        case "client":
          key = v.clientId;
          label = v.clientName;
          break;
        case "segment":
          key = v.segmentCode;
          label = v.segmentLabel;
          break;
        case "location":
          key = v.locationId;
          label = v.locationName;
          break;
        default:
          key = v.workerId;
          label = `${v.firstName} ${v.lastName}`;
      }
      const cur = aggregates.get(key) ?? {
        key,
        label,
        visitCount: 0,
        totalVisitHours: 0,
        openVisits: 0,
      };
      cur.visitCount += 1;
      if (v.visitHours != null) cur.totalVisitHours += v.visitHours;
      if (v.checkedOutAt == null) cur.openVisits += 1;
      aggregates.set(key, cur);
    }

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      locationId: q.locationId ?? null,
      workerId: q.workerId ?? null,
      clientId: q.clientId ?? null,
      segmentCode: q.segmentCode ?? null,
      groupBy: q.groupBy,
      visits,
      summary: [...aggregates.values()].map((a) => ({
        ...a,
        totalVisitHours: Math.round(a.totalVisitHours * 100) / 100,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Labor compliance events for payroll (missed/late meal, missed rest, etc.).
 */
payrollRouter.get("/compliance", async (req, res, next) => {
  try {
    const q = rangeSchema
      .extend({
        eventType: z
          .enum([
            "missed_meal",
            "late_meal",
            "missed_rest",
            "auto_lunch_without_relief",
            "interrupted_meal",
            "meal_window_violation",
            "other",
          ])
          .optional(),
        unresolvedOnly: z
          .enum(["true", "false"])
          .optional()
          .transform((v) => v === "true"),
      })
      .parse(req.query);

    const { rows } = await pool.query(
      `SELECT
          e.id, e.event_type, e.severity, e.detected_at, e.resolved_at,
          e.resolution_notes, e.details, e.jurisdiction_code, e.rule_set_id,
          e.time_entry_id, e.related_lunch_break_id,
          e.location_id, l.name AS location_name,
          e.worker_id, w.first_name, w.last_name, w.external_payroll_id,
          rs.version_label AS rule_set_version,
          rs.ot_weekly_threshold_hours,
          rs.ot_daily_threshold_hours,
          rs.ot_consecutive_hours_threshold,
          rs.ot_rate_multiplier
       FROM labor_compliance_events e
       JOIN locations l ON l.id = e.location_id
       JOIN workers w ON w.id = e.worker_id
       LEFT JOIN labor_rule_sets rs ON rs.id = e.rule_set_id
       WHERE e.detected_at >= $1::timestamptz
         AND e.detected_at < $2::timestamptz
         AND ($3::uuid IS NULL OR e.location_id = $3)
         AND ($4::uuid IS NULL OR e.worker_id = $4)
         AND ($5::text IS NULL OR e.event_type = $5)
         AND ($6::boolean IS FALSE OR e.resolved_at IS NULL)
       ORDER BY e.detected_at`,
      [
        q.from,
        q.to,
        q.locationId ?? null,
        q.workerId ?? null,
        q.eventType ?? null,
        q.unresolvedOnly ?? false,
      ],
    );

    res.json({
      apiVersion: "v1",
      from: q.from,
      to: q.to,
      events: rows.map((r) => ({
        id: r.id,
        eventType: r.event_type,
        severity: r.severity,
        detectedAt: r.detected_at,
        resolvedAt: r.resolved_at,
        resolutionNotes: r.resolution_notes,
        details: r.details,
        jurisdictionCode: r.jurisdiction_code,
        ruleSetId: r.rule_set_id,
        ruleSetVersion: r.rule_set_version,
        timeEntryId: r.time_entry_id,
        relatedLunchBreakId: r.related_lunch_break_id,
        locationId: r.location_id,
        locationName: r.location_name,
        workerId: r.worker_id,
        firstName: r.first_name,
        lastName: r.last_name,
        externalPayrollId: r.external_payroll_id,
        overtimeThresholds: {
          weeklyThresholdHours:
            r.ot_weekly_threshold_hours != null
              ? Number(r.ot_weekly_threshold_hours)
              : null,
          dailyThresholdHours:
            r.ot_daily_threshold_hours != null
              ? Number(r.ot_daily_threshold_hours)
              : null,
          consecutiveHoursThreshold:
            r.ot_consecutive_hours_threshold != null
              ? Number(r.ot_consecutive_hours_threshold)
              : null,
          rateMultiplier:
            r.ot_rate_multiplier != null
              ? Number(r.ot_rate_multiplier)
              : null,
        },
      })),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.post(
  "/compliance/evaluate/:timeEntryId",
  async (req, res, next) => {
    try {
      const includeMissedRest =
        req.query.includeMissedRest === "true" ||
        req.body?.includeMissedRest === true;
      const { rows } = await pool.query(
        `SELECT id FROM time_entries WHERE id = $1`,
        [req.params.timeEntryId],
      );
      if (!rows[0]) throw notFound("Time entry not found");

      const result = await evaluateTimeEntryCompliance(
        pool,
        req.params.timeEntryId,
        { includeMissedRest },
      );
      res.json({
        apiVersion: "v1",
        timeEntryId: req.params.timeEntryId,
        recordedEventIds: result.recorded,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Overtime thresholds from current labor rule sets (data-driven).
 */
payrollRouter.get("/overtime-thresholds", async (req, res, next) => {
  try {
    const q = z
      .object({
        locationId: z.string().uuid().optional(),
        jurisdictionCode: z.string().optional(),
      })
      .parse(req.query);

    if (q.locationId) {
      const reconcile = await checkAutoLunchAgainstRuleSet(pool, q.locationId);
      const { rows } = await pool.query(
        `SELECT rs.*
         FROM locations l
         JOIN labor_rule_sets rs
           ON rs.jurisdiction_code = l.labor_jurisdiction_code
          AND rs.is_current
         WHERE l.id = $1`,
        [q.locationId],
      );
      res.json({
        apiVersion: "v1",
        locationId: q.locationId,
        jurisdictionCode: reconcile.jurisdictionCode,
        autoLunchReconcile: {
          status: reconcile.reconcileStatus,
          confirmationRequired: reconcile.confirmationRequired,
          unpaidRequiresDutyFreeAttestation:
            reconcile.unpaidRequiresDutyFreeAttestation,
          timingFits: reconcile.timingFits,
          suggestedOffsetMinutes: reconcile.suggestedOffsetMinutes,
          suggestedDurationMinutes: reconcile.suggestedDurationMinutes,
          autoMealNotes: reconcile.autoMealNotes,
          legalConfirmationNotes: reconcile.legalConfirmationNotes,
        },
        thresholds: rows[0] ? mapOvertimeThresholds(rows[0]) : null,
      });
      return;
    }

    const { rows } = await pool.query(
      `SELECT rs.*
       FROM labor_rule_sets rs
       JOIN labor_jurisdictions j ON j.code = rs.jurisdiction_code
       WHERE rs.is_current = true
         AND j.is_active = true
         AND ($1::text IS NULL OR rs.jurisdiction_code = $1)
       ORDER BY rs.jurisdiction_code`,
      [q.jurisdictionCode ?? null],
    );

    res.json({
      apiVersion: "v1",
      thresholds: rows.map(mapOvertimeThresholds),
    });
  } catch (err) {
    next(err);
  }
});

payrollRouter.get("/labor-rule-sets", async (req, res, next) => {
  try {
    const q = z
      .object({
        jurisdictionCode: z.string().optional(),
        currentOnly: z
          .enum(["true", "false"])
          .optional()
          .transform((v) => v !== "false"),
      })
      .parse(req.query);

    const { rows } = await pool.query(
      `SELECT rs.*, j.name AS jurisdiction_name, j.is_future
       FROM labor_rule_sets rs
       JOIN labor_jurisdictions j ON j.code = rs.jurisdiction_code
       WHERE ($1::text IS NULL OR rs.jurisdiction_code = $1)
         AND ($2::boolean IS FALSE OR rs.is_current = true)
       ORDER BY rs.jurisdiction_code, rs.effective_from DESC`,
      [q.jurisdictionCode ?? null, q.currentOnly ?? true],
    );

    res.json({
      apiVersion: "v1",
      ruleSets: rows.map((r) => ({
        id: r.id,
        jurisdictionCode: r.jurisdiction_code,
        jurisdictionName: r.jurisdiction_name,
        isFuture: r.is_future,
        versionLabel: r.version_label,
        effectiveFrom: r.effective_from,
        effectiveTo: r.effective_to,
        isCurrent: r.is_current,
        meal: {
          requiredAfterHours:
            r.meal_required_after_hours != null
              ? Number(r.meal_required_after_hours)
              : null,
          minMinutes: r.meal_min_minutes,
          earliestStartHours:
            r.meal_earliest_start_hours != null
              ? Number(r.meal_earliest_start_hours)
              : null,
          latestStartHours:
            r.meal_latest_start_hours != null
              ? Number(r.meal_latest_start_hours)
              : null,
          unpaidRequiresDutyFree: r.meal_unpaid_requires_duty_free,
          timingWindows: r.meal_timing_windows,
        },
        rest: {
          minutes: r.rest_minutes,
          perHours:
            r.rest_per_hours != null ? Number(r.rest_per_hours) : null,
          maxHoursWithout:
            r.rest_max_hours_without != null
              ? Number(r.rest_max_hours_without)
              : null,
          paid: r.rest_paid,
        },
        overtime: mapOvertimeThresholds(r),
        autoMeal: {
          suggestOffsetMinutes: r.auto_meal_suggest_offset_minutes,
          suggestDurationMinutes: r.auto_meal_suggest_duration_minutes,
          requireConfirmation: r.auto_meal_require_confirmation,
          timingFitsDefaultOffset: r.auto_meal_timing_fits_default_offset,
          notes: r.auto_meal_notes,
        },
        legalConfirmationNotes: r.legal_confirmation_notes,
        sourceNotes: r.source_notes,
      })),
    });
  } catch (err) {
    next(err);
  }
});
