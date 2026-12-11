import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { forbidden, notFound } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/notifications",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const workerId =
        req.auth?.kind === "worker"
          ? req.auth.workerId
          : z.string().uuid().parse(req.query.workerId);
      const unreadOnly = req.query.unreadOnly === "true";

      const { rows } = await pool.query(
        `SELECT id, worker_id, kind, title, body, payload, created_at, read_at
         FROM worker_notifications
         WHERE worker_id = $1
           AND ($2::boolean = false OR read_at IS NULL)
         ORDER BY created_at DESC
         LIMIT 100`,
        [workerId, unreadOnly],
      );
      res.json({
        notifications: rows.map((r) => ({
          id: r.id,
          workerId: r.worker_id,
          kind: r.kind,
          title: r.title,
          body: r.body,
          payload: r.payload,
          createdAt: r.created_at,
          readAt: r.read_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.post(
  "/notifications/:id/read",
  requireAuth("admin", "worker"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `UPDATE worker_notifications
         SET read_at = COALESCE(read_at, now())
         WHERE id = $1
         RETURNING *`,
        [req.params.id],
      );
      if (!rows[0]) throw notFound("Notification not found");
      if (
        req.auth?.kind === "worker" &&
        rows[0].worker_id !== req.auth.workerId
      ) {
        throw forbidden();
      }
      res.json({
        notification: {
          id: rows[0].id,
          readAt: rows[0].read_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
