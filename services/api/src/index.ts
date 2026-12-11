import { createApp } from "./app.js";
import { config } from "./config.js";
import { applyMigrations } from "./db/migrate.js";
import { pool } from "./db/pool.js";
import { startAutoLunchScheduler } from "./services/autoLunch.js";

async function main() {
  const applied = await applyMigrations();
  if (applied.length) {
    console.log(`Migrations applied: ${applied.join(", ")}`);
  }

  const app = createApp();
  const timer = startAutoLunchScheduler(pool, config.autoLunchPollMs);

  const server = app.listen(config.port, () => {
    console.log(`API listening on :${config.port}`);
  });

  const shutdown = async () => {
    clearInterval(timer);
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
