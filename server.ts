import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { createBackendApp } from "./backend/src/app.js";
import { ensureExtraTables } from "./backend/src/config/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startUnifiedPreviewServer() {
  await ensureExtraTables();

  const app = createBackendApp();

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, "frontend/vite.config.ts"),
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "frontend/dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  const portArgIdx = process.argv.indexOf("--port");
  const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
  const PORT =
    !Number.isNaN(cliPort) && cliPort > 0
      ? cliPort
      : process.env.NODE_ENV === "production"
      ? Number(process.env.PORT || 3000)
      : 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FHIR Telehealth unified preview running at http://localhost:${PORT}`);
  });
}

startUnifiedPreviewServer();
