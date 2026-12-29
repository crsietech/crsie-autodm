import { and, eq, gt } from "drizzle-orm";
import type { Context, Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createDb, sessions, users, workspaceMembers, workspaces } from "../../db";
import type { WorkspaceRole } from "../../shared/types";
import type { AppVariables, WorkerEnv } from "../types";
import { randomId, sha256Hex } from "./crypto";

const SESSION_COOKIE_NAME = "crsie_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  MEMBER: 1,
  ADMIN: 2,
  OWNER: 3,
};

export function hasRole(role: WorkspaceRole, minimum: WorkspaceRole): boolean {
  return ROLE_WEIGHT[role] >= ROLE_WEIGHT[minimum];
}

export async function createUserSession(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  userId: string
): Promise<string> {
  const rawToken = `${randomId("sess")}.${crypto.randomUUID()}`;
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  const db = createDb(c.env.DB);
  await db.insert(sessions).values({
    id: randomId("s"),
    userId,
    tokenHash,
    expiresAt,
    createdAt: now,
  });

  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "Lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return rawToken;
}

export async function clearUserSession(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>
): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    const db = createDb(c.env.DB);
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
}

export async function resolveSessionUser(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>
) {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const db = createDb(c.env.DB);
  const now = Date.now();

  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      name: users.name,
      isSuperAdmin: users.isSuperAdmin,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!rows.length) return null;
  const row = rows[0];
  return {
    id: row.userId,
    email: row.email,
    name: row.name,
    isSuperAdmin: row.isSuperAdmin,
  };
}

export async function requireAuth(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  next: Next
) {
  const user = await resolveSessionUser(c);
  if (!user) {
    return c.json({ success: false, error: "Authentication required" }, 401);
  }
  c.set("user", user);
  await next();
}

export async function requireWorkspace(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  next: Next
) {
  const user = c.get("user") ?? (await resolveSessionUser(c));
  if (!user) {
    return c.json({ success: false, error: "Authentication required" }, 401);
  }
  c.set("user", user);

  const requestedWorkspaceId = c.req.header("x-workspace-id");
  const db = createDb(c.env.DB);

  const membershipQuery = requestedWorkspaceId
    ? and(
        eq(workspaceMembers.userId, user.id),
        eq(workspaceMembers.workspaceId, requestedWorkspaceId)
      )
    : eq(workspaceMembers.userId, user.id);

  const rows = await db
    .select({
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(membershipQuery)
    .limit(1);

  if (!rows.length) {
    return c.json({ success: false, error: "Workspace access denied" }, 403);
  }

  const row = rows[0];
  c.set("workspace", {
    workspaceId: row.workspaceId,
    workspaceName: row.workspaceName,
    role: row.role as WorkspaceRole,
  });
  await next();
}

export function requireRole(minimumRole: WorkspaceRole) {
  return async (
    c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
    next: Next
  ) => {
    const ws = c.get("workspace");
    if (!ws || !hasRole(ws.role, minimumRole)) {
      return c.json(
        {
          success: false,
          error: `Requires workspace role ${minimumRole} or higher`,
        },
        403
      );
    }
    await next();
  };
}
