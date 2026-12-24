import bcrypt from "bcryptjs";
import crypto from "crypto";
import readline from "readline";
import {
  closeDatabase,
  DEMO_ADMIN_ID,
  initializeDatabase,
  queryOne,
  withTransaction,
} from "../config/db.js";
import { getAdminEmail, getAdminName, getAdminPassword } from "../config/env.js";

const BCRYPT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function promptLine(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptPassword(question: string): Promise<string> {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      resolve("");
      return;
    }

    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.removeListener("data", onData);
          stdin.setRawMode(wasRaw);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.removeListener("data", onData);
          stdin.setRawMode(wasRaw);
          stdin.pause();
          process.stdout.write("\nAborted.\n");
          process.exit(1);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch >= " ") {
          value += ch;
          process.stdout.write("*");
        }
      }
    };

    stdin.on("data", onData);
  });
}

async function main() {
  let dbInitialized = false;
  try {
    const envPassword = getAdminPassword();
    const envEmail = getAdminEmail();
    const envName = (process.env.ADMIN_NAME || "").trim();

    if (envPassword && (envPassword.length < 8 || envPassword.length > 128)) {
      console.error("Error: ADMIN_PASSWORD must be between 8 and 128 characters.");
      process.exitCode = 1;
      return;
    }

    const pool = await initializeDatabase();
    if (!pool) {
      console.error(
        "Error: Unable to connect to Supabase PostgreSQL. Set DATABASE_URL in .env or backend/.env first."
      );
      process.exitCode = 1;
      return;
    }
    dbInitialized = true;

    const existingAdmin = await queryOne<{ id: string; name: string; email: string }>(
      "SELECT id, name, email FROM public.users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
    );

    let targetEmail = envEmail;
    if (!targetEmail) {
      if (existingAdmin) {
        if (!envPassword && process.stdin.isTTY) {
          const entered = await promptLine(`Admin email [${existingAdmin.email}]: `);
          targetEmail = (entered || existingAdmin.email).toLowerCase();
        } else {
          targetEmail = existingAdmin.email.toLowerCase();
        }
      } else if (process.stdin.isTTY) {
        targetEmail = (await promptLine("Admin email: ")).toLowerCase();
      } else {
        console.error(
          "Error: No administrator account exists yet. Provide ADMIN_EMAIL and ADMIN_PASSWORD environment variables, or run interactively in a terminal."
        );
        process.exitCode = 1;
        return;
      }
    }

    if (!EMAIL_REGEX.test(targetEmail) || targetEmail.length > 254) {
      console.error("Error: Please provide a valid administrator email address.");
      process.exitCode = 1;
      return;
    }

    let nextPassword = envPassword;
    if (!nextPassword) {
      if (!process.stdin.isTTY) {
        console.error(
          "Error: Provide ADMIN_PASSWORD (8-128 characters) in the environment, or run interactively in a terminal."
        );
        process.exitCode = 1;
        return;
      }
      nextPassword = await promptPassword("New administrator password (min 8 chars): ");
      if (nextPassword.length < 8 || nextPassword.length > 128) {
        console.error("Error: Password must be between 8 and 128 characters.");
        process.exitCode = 1;
        return;
      }
      const confirm = await promptPassword("Confirm new administrator password: ");
      if (nextPassword !== confirm) {
        console.error("Error: Passwords do not match.");
        process.exitCode = 1;
        return;
      }
    }

    const passwordHash = await bcrypt.hash(nextPassword, BCRYPT_ROUNDS);
    const now = new Date().toISOString();

    const result = await withTransaction(async (client) => {
      const adminRes = await client.query<{ id: string; name: string; email: string }>(
        "SELECT id, name, email FROM public.users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
      );
      const adminRow = adminRes.rows[0];

      const collisionRes = await client.query<{ id: string; role: string }>(
        "SELECT id, role FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1",
        [targetEmail]
      );
      const collision = collisionRes.rows[0];

      if (adminRow) {
        if (collision && collision.id !== adminRow.id) {
          throw new Error(`Email ${targetEmail} is already used by another account.`);
        }
        const nextName = envName || adminRow.name;
        await client.query(
          "UPDATE public.users SET name = $1, email = $2, password_hash = $3 WHERE id = $4",
          [nextName, targetEmail, passwordHash, adminRow.id]
        );
        await client.query("DELETE FROM public.password_resets WHERE LOWER(email) = LOWER($1)", [
          adminRow.email,
        ]);
        await client.query("DELETE FROM public.password_resets WHERE LOWER(email) = LOWER($1)", [
          targetEmail,
        ]);
        return { action: "updated" as const, email: targetEmail };
      }

      if (collision) {
        throw new Error(`Email ${targetEmail} is already used by another account.`);
      }

      const idTaken = await client.query("SELECT id FROM public.users WHERE id = $1 LIMIT 1", [
        DEMO_ADMIN_ID,
      ]);
      const adminId = (idTaken.rowCount || 0) > 0 ? crypto.randomUUID() : DEMO_ADMIN_ID;
      await client.query(
        "INSERT INTO public.users (id, name, email, password_hash, role, created_at) VALUES ($1, $2, $3, $4, 'admin', $5)",
        [adminId, getAdminName(), targetEmail, passwordHash, now]
      );
      return { action: "created" as const, email: targetEmail };
    });

    if (result.action === "created") {
      console.log(`Administrator account created for ${result.email}.`);
    } else {
      console.log(`Administrator password updated for ${result.email}.`);
    }
    console.log(
      "Note: If ADMIN_PASSWORD is set permanently in your server environment or .env file, update it there as well and restart the server."
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Failed to reset administrator password: ${message}`);
    process.exitCode = 1;
  } finally {
    if (dbInitialized) {
      await closeDatabase();
    }
  }
}

main();
