import axios from "axios";
import { spawn, spawnSync, type ChildProcess } from "child_process";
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

function getPythonCandidates(): string[] {
  const candidates: string[] = [];
  if (process.env.PYTHON_BIN) candidates.push(process.env.PYTHON_BIN);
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
    if (fs.existsSync(candidate)) candidates.push(candidate);
  }
  candidates.push(process.platform === "win32" ? "python" : "python3");
  return Array.from(new Set(candidates));
}

function findMissingPythonModules(pythonBin: string, modules: string[]): string[] | null {
  const script =
    "import importlib.util, json, sys; " +
    `mods = ${JSON.stringify(modules)}; ` +
    "print(json.dumps([m for m in mods if importlib.util.find_spec(m) is None]))";
  const result = spawnSync(pythonBin, ["-c", script], {
    encoding: "utf8",
    timeout: 5000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) {
    return null;
  }
  try {
    const parsed = JSON.parse((result.stdout || "").trim());
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

function resolvePythonWithDeps(requiredModules: string[]): {
  pythonBin: string | null;
  missing: string[] | null;
} {
  let lastMissing: string[] | null = null;
  for (const candidate of getPythonCandidates()) {
    const missing = findMissingPythonModules(candidate, requiredModules);
    if (missing === null) continue;
    if (missing.length === 0) {
      return { pythonBin: candidate, missing: [] };
    }
    lastMissing = missing;
  }
  return { pythonBin: null, missing: lastMissing };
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
    console.log(`[ML Service] Missing ${mlScript}; Node calibrated fallback active.`);
    return;
  }

  const registryPath = path.resolve(__dirname, "ml-services", "models", "model_registry.json");
  const needsTraining = !fs.existsSync(registryPath);
  const requiredModules = needsTraining
    ? ["joblib", "numpy", "pandas", "sklearn", "matplotlib"]
    : ["joblib", "numpy", "pandas", "sklearn"];

  const { pythonBin, missing } = resolvePythonWithDeps(requiredModules);
  if (!pythonBin) {
    const detail =
      missing && missing.length > 0
        ? `missing Python package(s): ${missing.join(", ")}`
        : "Python 3 interpreter not available";
    console.log(
      `[ML Service] Skipping local Python microservice (${detail}). ` +
        "Install with `pip install -r ml-services/requirements.txt` to enable all 8 .joblib models; " +
        "Node calibrated fallback is active."
    );
    return;
  }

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

async function shutdownChildren() {
  if (mlChild && !mlChild.killed) {
    mlChild.kill("SIGTERM");
    mlChild = null;
  }
  await closeDatabase().catch(() => undefined);
}

process.on("SIGINT", () => {
  void shutdownChildren().finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void shutdownChildren().finally(() => process.exit(0));
});

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught exception:", err);
});

async function startUnifiedPreviewServer() {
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

  // Connect to Supabase PostgreSQL and optional Python ML service without blocking port 3000
  void (async () => {
    try {
      await initializeDatabase();
    } catch (err) {
      console.error("[Database] Background initialization error:", err);
    }
    try {
      await ensurePythonMlService();
    } catch (err) {
      console.error("[ML Service] Background startup error:", err);
    }
  })();
}

startUnifiedPreviewServer().catch((err) => {
  console.error("[Server] Fatal startup error:", err);
  process.exit(1);
});
