import { createBackendApp } from "./app.js";
import { closeDatabase, initializeDatabase } from "./config/db.js";
import { env } from "./config/env.js";

async function startBackend() {
  await initializeDatabase();
  const app = createBackendApp();
  const PORT = env.port || 5000;
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`FHIR Telehealth Backend listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startBackend();
