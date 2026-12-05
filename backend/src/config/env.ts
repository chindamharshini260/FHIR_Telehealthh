import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env (commented vars like # DATABASE_URL leave runtime env vars intact)
dotenv.config({ path: path.resolve(__dirname, "../../.env"), override: true });

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl: process.env.DATABASE_URL || "",
  flaskUrl: process.env.FLASK_URL || "",
};
