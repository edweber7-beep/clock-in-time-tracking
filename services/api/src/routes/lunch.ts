import { Router } from "express";
import { z } from "zod";
import { withTransaction } from "../db/pool.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  getOpenLunch,
  getOpenTimeEntry,
} from "../services/assignments.js";
import {
  getCurrentRuleSetForLocation,
  recordDutyFreeAttestation,
} from "../services/laborCompliance.js";

export const lunchRouter = Router();

const startSchema = z.object({
  workerId: z.string().uuid().optional(),
  isPaid: z.boolean().optional(),
  at: z.string().datetime().optional(),
});

const endSchema = z.object({
  workerId: z.string().uuid().optional(),
  at: z.string().datetime().optional(),
  /** Attest that an unpaid meal was duty-free (required by many rule sets for auto lunch). */
  relievedOfDuties: z.boolean().optional(),
});

function resolveWorkerId(req: {
  auth?: Express.Request["auth"];
  bodyWorkerId?: string;
}): string {
  if (req.auth?.kind === "worker") return req.auth.workerId;
  if (req.bodyWorkerId) return req.bodyWorkerId;
  throw forbidden("workerId required");
}

lunchRouter.post(
  "/lunch/start",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = startSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();

      const lunch = await withTransaction(async (db) => {
        const open = await getOpenTimeEntry(db, workerId);
        if (!open) throw notFound("No open time entry");
        const existing = await getOpenLunch(db, open.id);
        if (existing) {
          throw conflict("Lunch already in progress", {
            lunchBreakId: existing.id,
          });
        }

        // Prefer location/worker effective paid flag when not specified.
        let isPaid = body.isPaid;
        if (isPaid === undefined) {
          const { rows } = await db.query(
            `SELECT effective_is_paid
             FROM worker_location_auto_lunch_settings
             WHERE worker_id = $1 AND location_id = $2
               AND starts_on <= CURRENT_DATE
               AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)
             LIMIT 1`,
            [workerId, open.location_id],
          );
          isPaid = rows[0]?.effective_is_paid ?? false;
        }

        const { rows } = await db.query(
          `INSERT INTO lunch_breaks (
             time_entry_id, started_at, is_paid, started_source
           ) VALUES ($1, $2, $3, 'manual')
           RETURNING *`,
          [open.id, at.toISOString(), isPaid],
        );
        return rows[0];
      });

      res.status(201).json({ lunchBreak: mapLunch(lunch) });
    } catch (err) {
      next(err);
    }
  },
);

lunchRouter.post(
  "/lunch/end",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const body = endSchema.parse(req.body);
      const workerId = resolveWorkerId({
        auth: req.auth,
        bodyWorkerId: body.workerId,
      });
      const at = body.at ? new Date(body.at) : new Date();

      const lunch = await withTransaction(async (db) => {
        const open = await getOpenTimeEntry(db, workerId);
        if (!open) throw notFound("No open time entry");
        const existing = await getOpenLunch(db, open.id);
        if (!existing) throw notFound("No open lunch break");

        const { rows } = await db.query(
          `UPDATE lunch_breaks
           SET ended_at = $2, ended_source = 'manual', updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [existing.id, at.toISOString()],
        );
        const closed = rows[0];

        if (body.relievedOfDuties) {
          const ctx = await getCurrentRuleSetForLocation(db, open.location_id);
          if (ctx?.jurisdictionCode) {
            await recordDutyFreeAttestation(db, {
              workerId,
              timeEntryId: open.id,
              locationId: open.location_id,
              jurisdictionCode: ctx.jurisdictionCode,
              ruleSetId: ctx.ruleSet?.id ?? null,
              lunchBreakId: closed.id,
            });
          }
        }

        return closed;
      });

      res.json({ lunchBreak: mapLunch(lunch) });
    } catch (err) {
      next(err);
    }
  },
);

function mapLunch(row: Record<string, unknown>) {
  return {
    id: row.id,
    timeEntryId: row.time_entry_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    isPaid: row.is_paid,
    startedSource: row.started_source,
    endedSource: row.ended_source,
    scheduledEndAt: row.scheduled_end_at,
    notificationSentAt: row.notification_sent_at,
    endedEarly: row.ended_early,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
