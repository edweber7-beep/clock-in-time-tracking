import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { badRequest, unauthorized } from "../errors.js";
import {
  requireAuth,
  signAdminToken,
  signWorkerToken,
} from "../middleware/auth.js";
import { randomBytes } from "node:crypto";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post("/auth/worker/login", async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      `SELECT id, email, password_hash, first_name, last_name, is_active
       FROM workers WHERE lower(email) = lower($1)`,
      [body.email],
    );
    const worker = rows[0];
    if (!worker?.password_hash || !worker.is_active) {
      throw unauthorized("Invalid credentials");
    }
    const ok = await bcrypt.compare(body.password, worker.password_hash);
    if (!ok) throw unauthorized("Invalid credentials");

    const token = signWorkerToken(worker.id, worker.email);
    res.json({
      token,
      worker: {
        id: worker.id,
        email: worker.email,
        firstName: worker.first_name,
        lastName: worker.last_name,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/admin/login", async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      `SELECT id, email, password_hash, role, display_name, is_active
       FROM admin_users WHERE lower(email) = lower($1)`,
      [body.email],
    );
    const admin = rows[0];
    if (!admin?.password_hash || !admin.is_active) {
      throw unauthorized("Invalid credentials");
    }
    const ok = await bcrypt.compare(body.password, admin.password_hash);
    if (!ok) throw unauthorized("Invalid credentials");

    const token = signAdminToken(admin.id, admin.email, admin.role);
    res.json({
      token,
      admin: {
        id: admin.id,
        email: admin.email,
        role: admin.role,
        displayName: admin.display_name,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/auth/me", requireAuth(), async (req, res) => {
  res.json({ auth: req.auth });
});

const createApiKeySchema = z.object({
  name: z.string().min(1),
  scopes: z.array(z.string()).default(["payroll:read"]),
});

authRouter.post(
  "/auth/api-keys",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = createApiKeySchema.parse(req.body);
      const raw = `ck_${randomBytes(24).toString("base64url")}`;
      const prefix = raw.slice(0, 11);
      const keyHash = await bcrypt.hash(raw, 10);
      const { rows } = await pool.query(
        `INSERT INTO api_keys (name, key_prefix, key_hash, scopes)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, scopes, created_at`,
        [body.name, prefix, keyHash, body.scopes],
      );
      res.status(201).json({
        apiKey: rows[0],
        secret: raw,
        warning: "Store the secret now; it will not be shown again.",
      });
    } catch (err) {
      next(err);
    }
  },
);

const setPasswordSchema = z.object({
  password: z.string().min(8),
});

authRouter.post(
  "/auth/workers/:workerId/password",
  requireAuth("admin"),
  async (req, res, next) => {
    try {
      const body = setPasswordSchema.parse(req.body);
      const hash = await bcrypt.hash(body.password, 10);
      const { rowCount } = await pool.query(
        `UPDATE workers SET password_hash = $2, updated_at = now() WHERE id = $1`,
        [req.params.workerId, hash],
      );
      if (!rowCount) throw badRequest("Worker not found");
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);
