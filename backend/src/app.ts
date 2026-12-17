import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { attachRequestRole } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import apiRouter from "./routes/index.js";

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Same-origin, curl, or server-to-server requests
  if (env.allowedOrigins.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (
      host.endsWith(".run.app") ||
      host.endsWith(".onrender.com") ||
      host.endsWith(".aistudio.google.com") ||
      host.endsWith(".googleusercontent.com")
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function createBackendApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin not allowed by CORS policy: ${origin}`));
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "10mb" }));
  app.use(attachRequestRole);
  app.use("/api", apiRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API endpoint not found" });
  });
  app.use(errorHandler);
  return app;
}
