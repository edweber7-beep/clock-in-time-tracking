import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { forbidden, unauthorized } from "../errors.js";
import type { AuthPrincipal } from "../types.js";

type JwtPayload =
  | { typ: "worker"; sub: string; email?: string | null }
  | { typ: "admin"; sub: string; email: string; role: "admin" | "manager" };

export function signWorkerToken(workerId: string, email: string | null): string {
  const payload: JwtPayload = { typ: "worker", sub: workerId, email };
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "12h" });
}

export function signAdminToken(
  adminId: string,
  email: string,
  role: "admin" | "manager",
): string {
  const payload: JwtPayload = { typ: "admin", sub: adminId, email, role };
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "12h" });
}

async function resolveApiKey(raw: string): Promise<AuthPrincipal | null> {
  if (!raw.startsWith("ck_")) return null;
  const prefix = raw.slice(0, 11);
  const { rows } = await pool.query<{
    id: string;
    name: string;
    key_hash: string;
    scopes: string[];
  }>(
    `SELECT id, name, key_hash, scopes
     FROM api_keys
     WHERE key_prefix = $1 AND is_active = true`,
    [prefix],
  );
  for (const row of rows) {
    if (await bcrypt.compare(raw, row.key_hash)) {
      await pool.query(
        "UPDATE api_keys SET last_used_at = now() WHERE id = $1",
        [row.id],
      );
      return {
        kind: "api_key",
        apiKeyId: row.id,
        name: row.name,
        scopes: row.scopes ?? [],
      };
    }
  }
  return null;
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.header("authorization");
    if (!header?.startsWith("Bearer ")) {
      next();
      return;
    }
    const token = header.slice("Bearer ".length).trim();
    if (!token) {
      next();
      return;
    }

    if (token.startsWith("ck_")) {
      const principal = await resolveApiKey(token);
      if (!principal) {
        next(unauthorized("Invalid API key"));
        return;
      }
      req.auth = principal;
      next();
      return;
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, config.jwtSecret) as JwtPayload;
    } catch {
      next(unauthorized("Invalid or expired token"));
      return;
    }

    if (decoded.typ === "worker") {
      req.auth = {
        kind: "worker",
        workerId: decoded.sub,
        email: decoded.email ?? null,
      };
    } else if (decoded.typ === "admin") {
      req.auth = {
        kind: "admin",
        adminId: decoded.sub,
        email: decoded.email,
        role: decoded.role,
      };
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(
  ...kinds: Array<AuthPrincipal["kind"]>
): (req: Request, _res: Response, next: NextFunction) => void {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (kinds.length && !kinds.includes(req.auth.kind)) {
      next(forbidden());
      return;
    }
    next();
  };
}

export function requireScope(scope: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (req.auth.kind === "admin") {
      next();
      return;
    }
    if (req.auth.kind === "api_key" && req.auth.scopes.includes(scope)) {
      next();
      return;
    }
    next(forbidden(`Missing scope: ${scope}`));
  };
}

export function requireWorkerSelfOrAdmin(
  workerIdParam = "workerId",
): (req: Request, _res: Response, next: NextFunction) => void {
  return (req, _res, next) => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (req.auth.kind === "admin") {
      next();
      return;
    }
    if (
      req.auth.kind === "worker" &&
      req.auth.workerId === req.params[workerIdParam]
    ) {
      next();
      return;
    }
    next(forbidden());
  };
}
