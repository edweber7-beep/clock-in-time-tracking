import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";

export const adminsRouter = Router();

const createAdminSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().optional(),
  role: z.enum(["admin", "manager"]).optional(),
});

/** Bootstrap or admin-only create. First admin may be created when none exist. */
adminsRouter.post("/admins", async (req, res, next) => {
  try {
    const body = createAdminSchema.parse(req.body);
    const { rows: existing } = await pool.query(
      "SELECT count(*)::int AS c FROM admin_users",
    );
    const count = existing[0]?.c ?? 0;
    if (count > 0) {
      // require admin auth for subsequent creates
      if (!req.auth || req.auth.kind !== "admin") {
        res.status(401).json({
          error: { code: "unauthorized", message: "Admin auth required" },
        });
        return;
      }
    }

    const hash = await bcrypt.hash(body.password, 10);
    const { rows } = await pool.query(
      `INSERT INTO admin_users (email, password_hash, display_name, role)
       VALUES ($1, $2, $3, COALESCE($4, 'admin'))
       RETURNING id, email, display_name, role, is_active, created_at`,
      [body.email, hash, body.displayName ?? null, body.role ?? "admin"],
    );
    res.status(201).json({ admin: rows[0] });
  } catch (err) {
    next(err);
  }
});

adminsRouter.get("/admins", requireAuth("admin"), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, email, display_name, role, is_active, created_at
       FROM admin_users ORDER BY email`,
    );
    res.json({ admins: rows });
  } catch (err) {
    next(err);
  }
});
