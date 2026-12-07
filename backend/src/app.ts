import cors from "cors";
import express from "express";
import { attachRequestRole } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import apiRouter from "./routes/index.js";

export function createBackendApp() {
  const app = express();
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "10mb" }));
  app.use(attachRequestRole);
  app.use("/api", apiRouter);
  app.use(errorHandler);
  return app;
}
