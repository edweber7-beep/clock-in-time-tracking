import type { Pool } from "pg";
import { checkAutoLunchAgainstRuleSet } from "./laborCompliance.js";
import { notifyWorker } from "./notifications.js";

type DueStart = {
  time_entry_id: string;
  worker_id: string;
  location_id: string;
  punched_in_at: Date;
  effective_duration_minutes: number;
  effective_is_paid: boolean;
  effective_trigger_type: string;
  effective_offset_minutes: number | null;
  effective_trigger_time: string | null;
  location_timezone: string;
};

function scheduledTimeDue(
  punchedInAt: Date,
  triggerTime: string,
  timezone: string,
  now: Date,
): boolean {
  // Interpret triggerTime (HH:MM:SS) in location timezone for the shift's local calendar day.
  const localDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(punchedInAt);
  const [hh, mm, ss] = triggerTime.split(":").map((p) => Number(p));
  // Build an ISO-like instant by formatting "now" parts; use Temporal-free offset probe.
  const probe = new Date(`${localDate}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss || 0).padStart(2, "0")}`);
  // Adjust probe to timezone by comparing formatted offset.
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "shortOffset",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  // Fallback: treat trigger as elapsed if local wall clock time >= trigger and punched_in is before trigger today.
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const nowLocalMinutes =
    Number(parts.hour === "24" ? "0" : parts.hour) * 60 + Number(parts.minute);
  const triggerMinutes = hh * 60 + mm;
  const punchedLocal = Object.fromEntries(
    fmt.formatToParts(punchedInAt).map((p) => [p.type, p.value]),
  );
  const punchedDay = `${punchedLocal.year}-${punchedLocal.month}-${punchedLocal.day}`;
  const nowDay = `${parts.year}-${parts.month}-${parts.day}`;
  if (punchedDay !== nowDay && punchedInAt > probe) {
    return false;
  }
  return nowLocalMinutes >= triggerMinutes && punchedInAt.getTime() <= now.getTime();
}

export async function processAutoLunchTick(
  db: Pool,
  now: Date = new Date(),
): Promise<{ started: number; ended: number }> {
  let started = 0;
  let ended = 0;

  // Due starts: open shifts with effective auto-lunch, no existing lunch on entry.
  const due = await db.query<DueStart>(
    `SELECT
        te.id AS time_entry_id,
        te.worker_id,
        te.location_id,
        te.punched_in_at,
        s.effective_duration_minutes,
        s.effective_is_paid,
        s.effective_trigger_type,
        s.effective_offset_minutes,
        s.effective_trigger_time::text AS effective_trigger_time,
        s.location_timezone
     FROM time_entries te
     JOIN worker_location_auto_lunch_settings s
       ON s.worker_id = te.worker_id AND s.location_id = te.location_id
     WHERE te.punched_out_at IS NULL
       AND s.effective_auto_lunch_enabled = true
       AND (s.ends_on IS NULL OR s.ends_on >= CURRENT_DATE)
       AND s.starts_on <= CURRENT_DATE
       AND NOT EXISTS (
         SELECT 1 FROM lunch_breaks lb WHERE lb.time_entry_id = te.id
       )`,
  );

  for (const row of due.rows) {
    let isDue = false;
    if (row.effective_trigger_type === "offset_from_shift_start") {
      const offsetMs = (row.effective_offset_minutes ?? 240) * 60_000;
      isDue = now.getTime() >= new Date(row.punched_in_at).getTime() + offsetMs;
    } else if (
      row.effective_trigger_type === "scheduled_time" &&
      row.effective_trigger_time
    ) {
      isDue = scheduledTimeDue(
        new Date(row.punched_in_at),
        row.effective_trigger_time,
        row.location_timezone,
        now,
      );
    }
    if (!isDue) continue;

    // Data-driven check against the location's labor rule set (no hard-coded states).
    const reconcile = await checkAutoLunchAgainstRuleSet(db, row.location_id);
    if (
      reconcile.reconcileStatus === "no_jurisdiction" ||
      reconcile.reconcileStatus === "no_current_rule_set"
    ) {
      // Still allow auto lunch when no jurisdiction is assigned; rule check is advisory.
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const openLunch = await client.query(
        `SELECT 1 FROM lunch_breaks WHERE time_entry_id = $1 FOR UPDATE`,
        [row.time_entry_id],
      );
      if (openLunch.rowCount) {
        await client.query("ROLLBACK");
        continue;
      }

      const duration = row.effective_duration_minutes ?? 30;
      const scheduledEnd = new Date(now.getTime() + duration * 60_000);
      const { rows: lunchRows } = await client.query<{ id: string }>(
        `INSERT INTO lunch_breaks (
           time_entry_id, started_at, is_paid, started_source,
           scheduled_end_at, notification_sent_at
         ) VALUES ($1, $2, $3, 'auto', $4, $2)
         RETURNING id`,
        [row.time_entry_id, now.toISOString(), row.effective_is_paid, scheduledEnd.toISOString()],
      );

      await notifyWorker(
        client,
        row.worker_id,
        "auto_lunch_start",
        "Time for lunch",
        `Your lunch break has started. You will be clocked back in after ${duration} minutes unless you end early.`,
        {
          lunchBreakId: lunchRows[0].id,
          timeEntryId: row.time_entry_id,
          locationId: row.location_id,
          scheduledEndAt: scheduledEnd.toISOString(),
          laborReconcileStatus: reconcile.reconcileStatus,
          confirmationRequired: reconcile.confirmationRequired,
          unpaidRequiresDutyFreeAttestation:
            reconcile.unpaidRequiresDutyFreeAttestation,
          suggestedOffsetMinutes: reconcile.suggestedOffsetMinutes,
          suggestedDurationMinutes: reconcile.suggestedDurationMinutes,
        },
      );
      await client.query("COMMIT");
      started += 1;
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("auto-lunch start failed", err);
    } finally {
      client.release();
    }
  }

  // Due ends: open auto lunches past scheduled_end_at
  const dueEnds = await db.query<{
    id: string;
    time_entry_id: string;
    worker_id: string;
  }>(
    `SELECT lb.id, lb.time_entry_id, te.worker_id
     FROM lunch_breaks lb
     JOIN time_entries te ON te.id = lb.time_entry_id
     WHERE lb.ended_at IS NULL
       AND lb.started_source = 'auto'
       AND lb.scheduled_end_at IS NOT NULL
       AND lb.scheduled_end_at <= $1`,
    [now.toISOString()],
  );

  for (const row of dueEnds.rows) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rowCount } = await client.query(
        `UPDATE lunch_breaks
         SET ended_at = $2, ended_source = 'auto', updated_at = now()
         WHERE id = $1 AND ended_at IS NULL`,
        [row.id, now.toISOString()],
      );
      if (!rowCount) {
        await client.query("ROLLBACK");
        continue;
      }
      await notifyWorker(
        client,
        row.worker_id,
        "auto_lunch_end",
        "Lunch ended",
        "Your lunch break ended and you are clocked back in.",
        {
          lunchBreakId: row.id,
          timeEntryId: row.time_entry_id,
        },
      );
      await client.query("COMMIT");
      ended += 1;
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("auto-lunch end failed", err);
    } finally {
      client.release();
    }
  }

  return { started, ended };
}

export function startAutoLunchScheduler(
  db: Pool,
  pollMs: number,
): NodeJS.Timeout {
  const tick = () => {
    processAutoLunchTick(db).catch((err) =>
      console.error("auto-lunch tick error", err),
    );
  };
  tick();
  return setInterval(tick, pollMs);
}
