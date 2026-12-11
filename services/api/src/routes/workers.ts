import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";

export const workersRouter = Router();

const workerBody = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email().nullable().optional(),
  phone: z.string().nullable().optional(),
  externalPayrollId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
  breadcrumbsEnabled: z.boolean().nullable().optional(),
  breadcrumbIntervalSeconds: z.number().int().positive().nullable().optional(),
  autoLunchEnabled: z.boolean().nullable().optional(),
  autoLunchTriggerType: z
    .enum(["offset_from_shift_start", "scheduled_time"])
    .nullable()
    .optional(),
  autoLunchOffsetMinutes: z.number().int().positive().nullable().optional(),
  autoLunchTriggerTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .nullable()
    .optional(),
  autoLunchDurationMinutes: z.number().int().positive().nullable().optional(),
  autoLunchIsPaid: z.boolean().nullable().optional(),
});

workersRouter.get("/workers", requireAuth("admin"), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, external_payroll_id, first_name, last_name, email, phone,
              is_active, breadcrumbs_enabled, breadcrumb_interval_seconds,
              auto_lunch_enabled, auto_lunch_trigger_type, auto_lunch_offset_minutes,
              auto_lunch_trigger_time, auto_lunch_duration_minutes, auto_lunch_is_paid,
              created_at, updated_at
       FROM workers
       ORDER BY last_name, first_name`,
    );
    res.json({ workers: rows.map(mapWorker) });
  } catch (err) {
    next(err);
  }
});

workersRouter.post("/workers", requireAuth("admin"), async (req, res, next) => {
  try {
    const body = workerBody.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO workers (
         first_name, last_name, email, phone, external_payroll_id, is_active,
         breadcrumbs_enabled, breadcrumb_interval_seconds,
         auto_lunch_enabled, auto_lunch_trigger_type, auto_lunch_offset_minutes,
         auto_lunch_trigger_time, auto_lunch_duration_minutes, auto_lunch_is_paid
       ) VALUES (
         $1,$2,$3,$4,$5,COALESCE($6,true),
         $7,$8,$9,$10,$11,$12,$13,$14
       )
       RETURNING *`,
      [
        body.firstName,
        body.lastName,
        body.email ?? null,
        body.phone ?? null,
        body.externalPayrollId ?? null,
        body.isActive ?? true,
        body.breadcrumbsEnabled ?? null,
        body.breadcrumbIntervalSeconds ?? null,
        body.autoLunchEnabled ?? null,
        body.autoLunchTriggerType ?? null,
        body.autoLunchOffsetMinutes ?? null,
        body.autoLunchTriggerTime ?? null,
        body.autoLunchDurationMinutes ?? null,
        body.autoLunchIsPaid ?? null,
      ],
    );
    res.status(201).json({ worker: mapWorker(rows[0]) });
  } catch (err) {
    next(err);
  }
});

workersRouter.get(
  "/workers/:workerId",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      if (
        req.auth?.kind === "worker" &&
        req.auth.workerId !== req.params.workerId
      ) {
        res.status(403).json({ error: { code: "forbidden", message: "Forbidden" } });
        return;
      }
      const { rows } = await pool.query(`SELECT * FROM workers WHERE id = $1`, [
        req.params.workerId,
      ]);
      if (!rows[0]) throw notFound("Worker not found");
      res.json({ worker: mapWorker(rows[0]) });
    } catch (err) {
      next(err);
    }
  },
);

workersRouter.patch(
  "/workers/:workerId",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = workerBody.partial().parse(req.body);
      // Only overwrite nullable override columns when the field is present in
      // the body (including explicit null to clear / inherit). Partial patches
      // must not wipe unspecified breadcrumb/auto-lunch overrides.
      const { rows } = await pool.query(
        `UPDATE workers SET
           first_name = COALESCE($2, first_name),
           last_name = COALESCE($3, last_name),
           email = COALESCE($4, email),
           phone = COALESCE($5, phone),
           external_payroll_id = COALESCE($6, external_payroll_id),
           is_active = COALESCE($7, is_active),
           breadcrumbs_enabled = CASE WHEN $15::boolean
             THEN $8 ELSE breadcrumbs_enabled END,
           breadcrumb_interval_seconds = CASE WHEN $16::boolean
             THEN $9 ELSE breadcrumb_interval_seconds END,
           auto_lunch_enabled = CASE WHEN $17::boolean
             THEN $10 ELSE auto_lunch_enabled END,
           auto_lunch_trigger_type = CASE WHEN $18::boolean
             THEN $11 ELSE auto_lunch_trigger_type END,
           auto_lunch_offset_minutes = CASE WHEN $19::boolean
             THEN $12 ELSE auto_lunch_offset_minutes END,
           auto_lunch_trigger_time = CASE WHEN $20::boolean
             THEN $13::time ELSE auto_lunch_trigger_time END,
           auto_lunch_duration_minutes = CASE WHEN $21::boolean
             THEN $14 ELSE auto_lunch_duration_minutes END,
           auto_lunch_is_paid = CASE WHEN $22::boolean
             THEN $23 ELSE auto_lunch_is_paid END,
           updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          req.params.workerId,
          body.firstName ?? null,
          body.lastName ?? null,
          body.email === undefined ? null : body.email,
          body.phone === undefined ? null : body.phone,
          body.externalPayrollId === undefined ? null : body.externalPayrollId,
          body.isActive ?? null,
          body.breadcrumbsEnabled === undefined ? null : body.breadcrumbsEnabled,
          body.breadcrumbIntervalSeconds === undefined
            ? null
            : body.breadcrumbIntervalSeconds,
          body.autoLunchEnabled === undefined ? null : body.autoLunchEnabled,
          body.autoLunchTriggerType === undefined
            ? null
            : body.autoLunchTriggerType,
          body.autoLunchOffsetMinutes === undefined
            ? null
            : body.autoLunchOffsetMinutes,
          body.autoLunchTriggerTime === undefined
            ? null
            : body.autoLunchTriggerTime,
          body.autoLunchDurationMinutes === undefined
            ? null
            : body.autoLunchDurationMinutes,
          body.breadcrumbsEnabled !== undefined,
          body.breadcrumbIntervalSeconds !== undefined,
          body.autoLunchEnabled !== undefined,
          body.autoLunchTriggerType !== undefined,
          body.autoLunchOffsetMinutes !== undefined,
          body.autoLunchTriggerTime !== undefined,
          body.autoLunchDurationMinutes !== undefined,
          body.autoLunchIsPaid !== undefined,
          body.autoLunchIsPaid === undefined ? null : body.autoLunchIsPaid,
        ],
      );
      if (!rows[0]) throw notFound("Worker not found");
      res.json({ worker: mapWorker(rows[0]) });
    } catch (err) {
      next(err);
    }
  },
);

const assignBody = z.object({
  locationId: z.string().uuid(),
  startsOn: z.string().optional(),
  endsOn: z.string().nullable().optional(),
  isPrimary: z.boolean().optional(),
});

workersRouter.post(
  "/workers/:workerId/assignments",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = assignBody.parse(req.body);
      const { rows } = await pool.query(
        `INSERT INTO worker_location_assignments
           (worker_id, location_id, starts_on, ends_on, is_primary)
         VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4::date, COALESCE($5, false))
         RETURNING *`,
        [
          req.params.workerId,
          body.locationId,
          body.startsOn ?? null,
          body.endsOn ?? null,
          body.isPrimary ?? false,
        ],
      );
      res.status(201).json({ assignment: rows[0] });
    } catch (err) {
      next(err);
    }
  },
);

workersRouter.get(
  "/workers/:workerId/settings",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      if (
        req.auth?.kind === "worker" &&
        req.auth.workerId !== req.params.workerId
      ) {
        res.status(403).json({ error: { code: "forbidden", message: "Forbidden" } });
        return;
      }
      const breadcrumbs = await pool.query(
        `SELECT * FROM worker_location_breadcrumb_settings
         WHERE worker_id = $1
           AND starts_on <= CURRENT_DATE
           AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)`,
        [req.params.workerId],
      );
      const autoLunch = await pool.query(
        `SELECT * FROM worker_location_auto_lunch_settings
         WHERE worker_id = $1
           AND starts_on <= CURRENT_DATE
           AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)`,
        [req.params.workerId],
      );
      res.json({
        breadcrumbs: breadcrumbs.rows,
        autoLunch: autoLunch.rows,
      });
    } catch (err) {
      next(err);
    }
  },
);

function mapWorker(row: Record<string, unknown>) {
  return {
    id: row.id,
    externalPayrollId: row.external_payroll_id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    isActive: row.is_active,
    breadcrumbsEnabled: row.breadcrumbs_enabled,
    breadcrumbIntervalSeconds: row.breadcrumb_interval_seconds,
    autoLunchEnabled: row.auto_lunch_enabled,
    autoLunchTriggerType: row.auto_lunch_trigger_type,
    autoLunchOffsetMinutes: row.auto_lunch_offset_minutes,
    autoLunchTriggerTime: row.auto_lunch_trigger_time,
    autoLunchDurationMinutes: row.auto_lunch_duration_minutes,
    autoLunchIsPaid: row.auto_lunch_is_paid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
