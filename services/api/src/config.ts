import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required env var ${name}`);
  }
  return value;
}

const nodeEnv = process.env.NODE_ENV ?? "development";
const jwtSecret = required(
  "JWT_SECRET",
  nodeEnv === "production" ? undefined : "dev-only-change-me",
);

if (
  nodeEnv === "production" &&
  (jwtSecret === "dev-only-change-me" || jwtSecret === "change-me-in-production")
) {
  throw new Error(
    "JWT_SECRET must be set to a strong value in production (not a placeholder)",
  );
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required(
    "DATABASE_URL",
    "postgres://clock_in:clock_in@localhost:5432/clock_in",
  ),
  jwtSecret,
  corsOrigins: (process.env.CORS_ORIGINS ?? "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  autoLunchPollMs: Number(process.env.AUTO_LUNCH_POLL_MS ?? 15_000),
  logLevel: process.env.LOG_LEVEL ?? "info",
  nodeEnv,
};
