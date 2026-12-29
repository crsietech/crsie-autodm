import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createDb, sessions, users, workspaceMembers, workspaces } from "../../db";
import { passwordSchema } from "../../shared/validation";
import { writeAuditLog } from "../lib/audit";
import {
  clearUserSession,
  createUserSession,
  requireAuth,
  resolveSessionUser,
} from "../lib/auth";
import { hashPassword, randomId, randomSlug, verifyPassword } from "../lib/crypto";
import { currentUtcDate } from "../lib/rate-limiter";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from "../lib/security";
import type { AppVariables, WorkerEnv } from "../types";

const authRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

const bootstrapSchema = z.object({
  email: z.string().email().max(200),
  name: z.string().trim().min(1).max(100),
  password: passwordSchema,
  workspaceName: z.string().trim().min(1).max(80).default("Personal Workspace"),
});

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

// Precomputed PBKDF2 dummy hash for timing normalization on unknown emails
const DUMMY_PBKDF2_HASH =
  "pbkdf2_sha256$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000";

authRoutes.get("/status", async (c) => {
  const db = createDb(c.env.DB);
  const [{ totalUsers }] = await db
    .select({ totalUsers: count() })
    .from(users);

  const needsBootstrap = Number(totalUsers) === 0;
  const user = needsBootstrap ? null : await resolveSessionUser(c);

  let userWorkspaces: Array<{
    workspaceId: string;
    name: string;
    slug: string;
    role: string;
  }> = [];

  if (user) {
    userWorkspaces = await db
      .select({
        workspaceId: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, user.id));
  }

  return c.json({
    success: true,
    data: {
      needsBootstrap,
      authenticated: Boolean(user),
      user,
      workspaces: userWorkspaces,
    },
  });
});

authRoutes.post("/bootstrap", async (c) => {
  const db = createDb(c.env.DB);
  const [{ totalUsers }] = await db
    .select({ totalUsers: count() })
    .from(users);

  if (Number(totalUsers) > 0) {
    return c.json(
      {
        success: false,
        error: "Instance is already initialized. Please sign in.",
      },
      409
    );
  }

  const body = await c.req.json().catch(() => null);
  const parsed = bootstrapSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        error: "Invalid setup inputs (password must include letters and numbers, min 8 chars)",
        details: parsed.error.flatten(),
      },
      400
    );
  }

  const now = Date.now();
  const userId = randomId("usr");
  const workspaceId = randomId("ws");
  const passwordHash = await hashPassword(parsed.data.password);
  const email = parsed.data.email.toLowerCase().trim();

  await db.insert(users).values({
    id: userId,
    email,
    name: parsed.data.name,
    passwordHash,
    isSuperAdmin: true,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(workspaces).values({
    id: workspaceId,
    name: parsed.data.workspaceName,
    slug: `ws-${randomSlug(8)}`,
    ownerId: userId,
    pollIntervalMinutes: Number.parseInt(
      c.env.DEFAULT_POLL_INTERVAL_MINUTES ?? "30",
      10
    ),
    pollingEnabled: false,
    dailyDmLimit: Number.parseInt(c.env.DAILY_DM_SAFETY_LIMIT ?? "500", 10),
    hourlyDmLimit: Number.parseInt(c.env.HOURLY_DM_SAFETY_LIMIT ?? "150", 10),
    dailyApiCallLimit: Number.parseInt(c.env.DAILY_API_CALL_LIMIT ?? "2000", 10),
    usageDate: currentUtcDate(),
    dmsSentToday: 0,
    apiCallsToday: 0,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(workspaceMembers).values({
    id: randomId("wm"),
    workspaceId,
    userId,
    role: "OWNER",
    createdAt: now,
  });

  await createUserSession(c, userId);

  await writeAuditLog(c.env.DB, {
    workspaceId,
    userId,
    category: "AUTH",
    action: "BOOTSTRAP_ADMIN",
    message: `Initialized CRSIE AutoDM owner account (${email})`,
  });

  return c.json(
    {
      success: true,
      data: {
        user: { id: userId, email, name: parsed.data.name, isSuperAdmin: true },
        workspaceId,
      },
    },
    201
  );
});

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ success: false, error: "Invalid credentials" }, 400);
  }

  const email = parsed.data.email.toLowerCase().trim();
  const ip = getClientIp(c);

  const rateLimit = await checkLoginRateLimit(c.env, ip, email);
  if (!rateLimit.allowed) {
    c.res.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return c.json(
      {
        success: false,
        error: "Too many failed login attempts. Please wait 15 minutes and try again.",
      },
      429
    );
  }

  const db = createDb(c.env.DB);
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const user = rows[0];
  const valid = user
    ? await verifyPassword(parsed.data.password, user.passwordHash)
    : await verifyPassword(parsed.data.password, DUMMY_PBKDF2_HASH).then(() => false);

  if (!user || !valid) {
    await recordLoginFailure(c.env, ip, email);
    await writeAuditLog(c.env.DB, {
      userId: user?.id ?? null,
      category: "SECURITY",
      level: "WARN",
      action: "LOGIN_FAILED",
      message: `Failed login attempt for ${email}`,
    });
    return c.json({ success: false, error: "Invalid credentials" }, 401);
  }

  await clearLoginFailures(c.env, ip, email);
  await createUserSession(c, user.id);
  await writeAuditLog(c.env.DB, {
    userId: user.id,
    category: "AUTH",
    action: "LOGIN_SUCCESS",
    message: `User ${email} signed in`,
  });

  return c.json({
    success: true,
    data: {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isSuperAdmin: user.isSuperAdmin,
      },
    },
  });
});

authRoutes.post("/change-password", requireAuth, async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { success: false, error: "Invalid password format (min 8 chars with letters and numbers)" },
      400
    );
  }

  const db = createDb(c.env.DB);
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "User not found" }, 404);
  }

  const valid = await verifyPassword(parsed.data.currentPassword, rows[0].passwordHash);
  if (!valid) {
    return c.json({ success: false, error: "Current password is incorrect" }, 401);
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: Date.now() })
    .where(eq(users.id, user.id));

  // Revoke all previous sessions and issue a fresh session to prevent session fixation
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  await createUserSession(c, user.id);

  await writeAuditLog(c.env.DB, {
    userId: user.id,
    category: "SECURITY",
    action: "PASSWORD_CHANGED",
    message: "User updated password and rotated all active sessions",
  });

  return c.json({ success: true });
});

authRoutes.post("/revoke-sessions", requireAuth, async (c) => {
  const user = c.get("user")!;
  const db = createDb(c.env.DB);
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  await clearUserSession(c);
  await writeAuditLog(c.env.DB, {
    userId: user.id,
    category: "SECURITY",
    action: "SESSIONS_REVOKED",
    message: "User revoked all active sessions",
  });
  return c.json({ success: true });
});

authRoutes.post("/logout", requireAuth, async (c) => {
  await clearUserSession(c);
  return c.json({ success: true });
});

export default authRoutes;
