import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import { authenticate } from "./middleware/auth.js";
import { errorHandler } from "./middleware/error.js";
import { adminsRouter } from "./routes/admins.js";
import { authRouter } from "./routes/auth.js";
import { breadcrumbsRouter } from "./routes/breadcrumbs.js";
import { clientsRouter } from "./routes/clients.js";
import { healthRouter } from "./routes/health.js";
import { locationsRouter } from "./routes/locations.js";
import { lunchRouter } from "./routes/lunch.js";
import { notificationsRouter } from "./routes/notifications.js";
import { payrollRouter } from "./routes/payroll.js";
import { punchesRouter } from "./routes/punches.js";
import { vehiclesRouter } from "./routes/vehicles.js";
import { visitsRouter } from "./routes/visits.js";
import { workersRouter } from "./routes/workers.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          // Non-browser clients (mobile native, server-to-server)
          callback(null, true);
          return;
        }
        if (
          config.corsOrigins.includes("*") ||
          config.corsOrigins.includes(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS blocked for origin ${origin}`));
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization"],
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(authenticate);

  app.use(healthRouter);
  app.use(authRouter);
  app.use(adminsRouter);
  app.use(workersRouter);
  app.use(locationsRouter);
  app.use(clientsRouter);
  app.use(punchesRouter);
  app.use(lunchRouter);
  app.use(visitsRouter);
  app.use(vehiclesRouter);
  app.use(breadcrumbsRouter);
  app.use(notificationsRouter);
  app.use("/v1/payroll", payrollRouter);

  app.use(errorHandler);
  return app;
}
