import { createBackendApp } from "./app.js";
import { ensureExtraTables } from "./config/db.js";
import { env } from "./config/env.js";

async function startBackend() {
  await ensureExtraTables();
  const app = createBackendApp();
  const PORT = env.port || 5000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FHIR Telehealth Backend listening on http://localhost:${PORT}`);
  });
}

startBackend();
