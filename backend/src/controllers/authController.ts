import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import {
  clearSessionCookie,
  createAuthToken,
  setSessionCookie,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { mockProfiles, mockUsers } from "../models/mockStore.js";
import type { User, UserRole } from "../models/types.js";
import { resolveEffectiveRole } from "../utils/roleUtils.js";

async function getOnboardingCompleted(userId: string, role: UserRole): Promise<boolean> {
  if (role !== "patient") return true;

  if (!useMockDb && pool) {
    try {
      const normalizedId = normalizePatientIdForQuery(userId);
      const profRes = await pool.query(
        "SELECT onboarding_completed FROM patient_profiles WHERE patient_id = $1 OR patient_id = $2 LIMIT 1",
        [userId, normalizedId]
      );
      if (profRes.rows.length > 0) {
        return Boolean(profRes.rows[0].onboarding_completed);
      }
      const condRes = await pool.query(
        "SELECT 1 FROM patient_conditions WHERE patient_id::text = $1 OR patient_id::text = $2 LIMIT 1",
        [userId, normalizedId]
      );
      if (condRes.rows.length > 0) {
        return true;
      }
      return false;
    } catch (err) {
      console.warn("PG onboarding status check fallback:", err);
    }
  }

  const profile = mockProfiles.find((p) => p.patient_id === userId);
  return Boolean(profile?.onboarding_completed);
}

export async function signup(req: Request, res: Response) {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Name, email and password are required",
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters",
      });
    }

    const cleanName = String(name).trim();
    const cleanEmail = String(email).trim().toLowerCase();

    if (!useMockDb && pool) {
      try {
        const existing = await pool.query(
          "SELECT id FROM users WHERE LOWER(email) = LOWER($1)",
          [cleanEmail]
        );
        if (existing.rows.length > 0) {
          return res.status(409).json({ message: "Email already registered" });
        }
        const passwordHash = await bcrypt.hash(password, 10);
        const result = await pool.query(
          `INSERT INTO users (name, email, password_hash, role)
           VALUES ($1, $2, $3, 'patient')
           RETURNING id, name, email, role, created_at`,
          [cleanName, cleanEmail, passwordHash]
        );
        const createdUser = result.rows[0];
        await pool.query(
          `INSERT INTO patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics)
           VALUES ($1, FALSE, FALSE, '{}'::jsonb)
           ON CONFLICT (patient_id) DO NOTHING`,
          [String(createdUser.id)]
        );

        const token = createAuthToken({
          id: String(createdUser.id),
          name: createdUser.name,
          email: createdUser.email,
          role: "patient",
        });
        setSessionCookie(req, res, token);

        return res.status(201).json({
          message: "Patient account created successfully",
          user: {
            id: String(createdUser.id),
            name: createdUser.name,
            email: createdUser.email,
            role: "patient",
            created_at: createdUser.created_at,
          },
          onboardingCompleted: false,
          token,
        });
      } catch (err) {
        console.warn("Falling back to mock signup:", err);
      }
    }

    const existingUser = mockUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existingUser) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const newUser: User = {
      id: `user-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      password_hash: passwordHash,
      role: "patient",
      created_at: new Date().toISOString(),
    };
    mockUsers.push(newUser);
    mockProfiles.push({
      patient_id: newUser.id,
      onboarding_completed: false,
      has_no_diagnosed_conditions: false,
      demographics: {},
      general_notes: null,
      updated_at: new Date().toISOString(),
    });

    const token = createAuthToken({
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: "patient",
    });
    setSessionCookie(req, res, token);

    return res.status(201).json({
      message: "Patient account created successfully",
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        created_at: newUser.created_at,
      },
      onboardingCompleted: false,
      token,
    });
  } catch (error) {
    console.error("Signup error:", error);
    return res.status(500).json({ message: "Server error during signup" });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required",
      });
    }

    const cleanEmail = String(email).trim();

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          "SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = LOWER($1)",
          [cleanEmail]
        );
        if (result.rows.length > 0) {
          const user = result.rows[0];
          const isBcrypt = typeof user.password_hash === "string" && user.password_hash.startsWith("$2");
          const match = isBcrypt
            ? await bcrypt.compare(password, user.password_hash)
            : password === user.password_hash;

          if (!match) {
            return res.status(401).json({ message: "Invalid email or password" });
          }

          const role = resolveEffectiveRole(user.role, user.email, user.name);
          const onboardingCompleted = await getOnboardingCompleted(String(user.id), role);
          const sessionUser = {
            id: String(user.id),
            name: user.name,
            email: user.email,
            role,
          };
          const token = createAuthToken(sessionUser);
          setSessionCookie(req, res, token);

          return res.json({
            message: "Login successful",
            user: sessionUser,
            onboardingCompleted,
            token,
          });
        }
      } catch (err) {
        console.warn("Falling back to mock login:", err);
      }
    }

    const user = mockUsers.find((u) => u.email.toLowerCase() === cleanEmail.toLowerCase());
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const role = resolveEffectiveRole(user.role, user.email, user.name);
    const onboardingCompleted = await getOnboardingCompleted(user.id, role);
    const sessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role,
    };
    const token = createAuthToken(sessionUser);
    setSessionCookie(req, res, token);

    return res.json({
      message: "Login successful",
      user: sessionUser,
      onboardingCompleted,
      token,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error during login" });
  }
}

export async function getMe(req: AuthenticatedRequest, res: Response) {
  if (!req.authUser) {
    return res.status(401).json({ message: "Not authenticated" });
  }

  const onboardingCompleted = await getOnboardingCompleted(
    req.authUser.id,
    req.authUser.role
  );

  return res.json({
    user: {
      id: req.authUser.id,
      name: req.authUser.name,
      email: req.authUser.email,
      role: req.authUser.role,
    },
    onboardingCompleted,
  });
}

export function logout(req: Request, res: Response) {
  clearSessionCookie(req, res);
  return res.json({ message: "Signed out successfully" });
}

export async function resetPassword(req: Request, res: Response) {
  try {
    const { email, newPassword } = req.body;
    if (!email || !newPassword) {
      return res.status(400).json({ message: "Email and new password are required" });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          "UPDATE users SET password_hash = $1 WHERE LOWER(email) = LOWER($2) RETURNING id, email",
          [passwordHash, String(email).trim()]
        );
        if (result.rows.length > 0) {
          return res.json({ message: "Password updated successfully. You can now sign in." });
        }
      } catch (err) {
        console.warn("PG password reset failed, checking mock:", err);
      }
    }

    const user = mockUsers.find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
    if (!user) {
      return res.status(404).json({ message: "No account found with that email address" });
    }
    user.password_hash = passwordHash;
    return res.json({ message: "Password updated successfully. You can now sign in." });
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({ message: "Unable to reset password" });
  }
}

export async function listDoctors(_req: Request, res: Response) {
  try {
    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          "SELECT id, name, email FROM users WHERE role = 'doctor'"
        );
        if (result.rows.length > 0) {
          return res.json(result.rows);
        }
      } catch (err) {
        console.warn("PG doctor fetch error, using mock:", err);
      }
    }

    const doctors = mockUsers
      .filter((u) => u.role === "doctor")
      .map(({ id, name, email }) => ({ id, name, email }));

    return res.json(doctors);
  } catch (error) {
    console.error("Error fetching doctors:", error);
    return res.status(500).json({ message: "Failed to fetch doctors" });
  }
}
