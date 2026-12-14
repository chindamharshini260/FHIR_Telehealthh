import axios from "axios";
import { spawn, type ChildProcess } from "child_process";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { createBackendApp } from "./backend/src/app.js";
import { closeDatabase, initializeDatabase } from "./backend/src/config/db.js";
import { env } from "./backend/src/config/env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mlChild: ChildProcess | null = null;

function isLocalMlService(urlStr: string): { isLocal: boolean; port: number } {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === "127.0.0.1" || host === "localhost" || host === "0.0.0.0";
    const port = Number(parsed.port || 5001);
    return { isLocal, port };
  } catch {
    return { isLocal: false, port: 5001 };
  }
}

async function waitForMlHealth(baseUrl: string, attempts = 15, delayMs = 200): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await axios.get(`${baseUrl}/health`, { timeout: 600 });
      if (res.status === 200) return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return false;
}

function resolvePythonBinary(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const venvCandidates =
    process.platform === "win32"
      ? [
          path.resolve(__dirname, "ml-services", "venv", "Scripts", "python.exe"),
          path.resolve(__dirname, "ml-services", ".venv", "Scripts", "python.exe"),
          path.resolve(__dirname, "venv", "Scripts", "python.exe"),
        ]
      : [
          path.resolve(__dirname, "ml-services", "venv", "bin", "python"),
          path.resolve(__dirname, "ml-services", ".venv", "bin", "python"),
          path.resolve(__dirname, "venv", "bin", "python"),
        ];
  for (const candidate of venvCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === "win32" ? "python" : "python3";
}

async function ensurePythonMlService(): Promise<void> {
  if (!env.flaskUrl) return;
  const alreadyHealthy = await waitForMlHealth(env.flaskUrl, 1, 50);
  if (alreadyHealthy) {
    console.log(`[ML Service] Connected to existing Python service at ${env.flaskUrl}`);
    return;
  }

  const { isLocal, port } = isLocalMlService(env.flaskUrl);
  if (!isLocal) {
    console.warn(`[ML Service] Remote service ${env.flaskUrl} did not respond to /health`);
    return;
  }

  const mlScript = path.resolve(__dirname, "ml-services", "app.py");
  if (!fs.existsSync(mlScript)) {
    console.warn(`[ML Service] Missing ${mlScript}; Node calibrated fallback active.`);
    return;
  }

  const pythonBin = resolvePythonBinary();
  mlChild = spawn(pythonBin, [mlScript], {
    cwd: path.resolve(__dirname, "ml-services"),
    env: {
      ...process.env,
      FLASK_PORT: String(port),
      PYTHONUNBUFFERED: "1",
      OMP_NUM_THREADS: "1",
      OPENBLAS_NUM_THREADS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  mlChild.stdout?.on("data", (chunk) => {
    const line = String(chunk).trim();
    if (line) console.log(`[ML Service] ${line}`);
  });
  mlChild.stderr?.on("data", (chunk) => {
    const line = String(chunk).trim();
    if (line) console.warn(`[ML Service stderr] ${line}`);
  });
  mlChild.on("exit", (code) => {
    if (code !== null && code !== 0) {
      console.warn(`[ML Service] Exited with code ${code}`);
    }
    mlChild = null;
  });

  const ready = await waitForMlHealth(env.flaskUrl, 20, 150);
  if (ready) {
    console.log(`[ML Service] Python ML microservice ready at ${env.flaskUrl}`);
  } else {
    console.warn("[ML Service] Python service startup timed out; Node calibrated fallback available.");
  }
}

function shutdownChildren() {
  if (mlChild && !mlChild.killed) {
    mlChild.kill("SIGTERM");
    mlChild = null;
  }
  closeDatabase();
}

process.on("SIGINT", () => {
  shutdownChildren();
  process.exit(0);
});
process.on("SIGTERM", () => {
  shutdownChildren();
  process.exit(0);
});

async function startUnifiedPreviewServer() {
  await initializeDatabase();
  await ensurePythonMlService();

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
