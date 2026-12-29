import type { Context, Next } from "hono";
import { writeAuditLog } from "./audit";
import type { AppVariables, WorkerEnv } from "../types";

const MAX_WEBHOOK_BYTES = 256 * 1024; // 256 KB
const MAX_API_BYTES = 512 * 1024; // 512 KB
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_FAILURES = 10;

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.cdninstagram.com https://*.fbcdn.net",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self' https://www.instagram.com https://www.facebook.com",
].join("; ");

export function applySecurityHeaders(c: Context) {
  const isHttps = new URL(c.req.url).protocol === "https:";
  c.res.headers.set("Content-Security-Policy", CSP_POLICY);
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("X-Frame-Options", "DENY");
  c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  c.res.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );
  if (isHttps) {
    c.res.headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  if (c.req.path.startsWith("/api/")) {
    c.res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  }
}

function getAllowedOrigins(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>
): Set<string> {
  const allowed = new Set<string>();
  allowed.add(new URL(c.req.url).origin);
  const configured = c.env.APP_URL?.trim();
  if (configured) {
    try {
      allowed.add(new URL(configured).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return allowed;
}

/**
 * Enforces strict same-origin CSRF protection and blocks cross-origin credentialed requests
 * on state-changing API endpoints (Meta signed endpoints are exempt and verified via HMAC).
 */
export async function csrfAndCorsGuard(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  next: Next
) {
  const path = c.req.path;
  if (!path.startsWith("/api/")) {
    await next();
    return;
  }

  // Signed server-to-server Meta endpoints use HMAC-SHA256 instead of cookies
  if (path === "/api/webhook" || path === "/api/meta/data-deletion") {
    await next();
    return;
  }

  const origin = c.req.header("origin");
  const allowedOrigins = getAllowedOrigins(c);

  if (c.req.method === "OPTIONS") {
    if (origin && allowedOrigins.has(origin)) {
      c.res.headers.set("Access-Control-Allow-Origin", origin);
      c.res.headers.set("Access-Control-Allow-Credentials", "true");
      c.res.headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
      c.res.headers.set("Access-Control-Allow-Headers", "Content-Type, x-workspace-id");
      return c.body(null, 204);
    }
    return c.json({ success: false, error: "CORS origin not allowed" }, 403);
  }

  const isMutation =
    c.req.method === "POST" ||
    c.req.method === "PATCH" ||
    c.req.method === "PUT" ||
    c.req.method === "DELETE";

  if (isMutation) {
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        return c.json({ success: false, error: "Cross-origin request blocked (CSRF)" }, 403);
      }
    } else {
      const referer = c.req.header("referer");
      if (referer) {
        try {
          if (!allowedOrigins.has(new URL(referer).origin)) {
            return c.json({ success: false, error: "Invalid referer origin (CSRF)" }, 403);
          }
        } catch {
          return c.json({ success: false, error: "Invalid referer header" }, 403);
        }
      }
    }
  }

  await next();

  if (origin && allowedOrigins.has(origin)) {
    c.res.headers.set("Access-Control-Allow-Origin", origin);
    c.res.headers.set("Access-Control-Allow-Credentials", "true");
    c.res.headers.set("Vary", "Origin");
  }
}

export async function bodySizeGuard(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  next: Next
) {
  const method = c.req.method;
  if (method === "POST" || method === "PATCH" || method === "PUT") {
    const limit =
      c.req.path === "/api/webhook" ? MAX_WEBHOOK_BYTES : MAX_API_BYTES;
    const contentLength = c.req.header("content-length");
    if (contentLength) {
      const bytes = Number.parseInt(contentLength, 10);
      if (Number.isFinite(bytes) && bytes > limit) {
        return c.json(
          { success: false, error: "Request payload exceeds size limit" },
          413
        );
      }
    }
  }
  await next();
}

export function getClientIp(c: Context): string {
  return (
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function checkLoginRateLimit(
  env: WorkerEnv,
  ip: string,
  email: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const ipKey = `ratelimit:login:ip:${ip}`;
  const emailKey = `ratelimit:login:email:${email}`;

  const [ipRaw, emailRaw] = await Promise.all([
    env.CACHE_KV.get(ipKey),
    env.CACHE_KV.get(emailKey),
  ]);

  const ipCount = ipRaw ? Number.parseInt(ipRaw, 10) : 0;
  const emailCount = emailRaw ? Number.parseInt(emailRaw, 10) : 0;

  if (ipCount >= MAX_LOGIN_FAILURES || emailCount >= MAX_LOGIN_FAILURES) {
    return { allowed: false, retryAfterSeconds: LOGIN_WINDOW_SECONDS };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordLoginFailure(
  env: WorkerEnv,
  ip: string,
  email: string
): Promise<void> {
  const ipKey = `ratelimit:login:ip:${ip}`;
  const emailKey = `ratelimit:login:email:${email}`;

  const [ipRaw, emailRaw] = await Promise.all([
    env.CACHE_KV.get(ipKey),
    env.CACHE_KV.get(emailKey),
  ]);

  const nextIp = (ipRaw ? Number.parseInt(ipRaw, 10) : 0) + 1;
  const nextEmail = (emailRaw ? Number.parseInt(emailRaw, 10) : 0) + 1;

  await Promise.all([
    env.CACHE_KV.put(ipKey, String(nextIp), {
      expirationTtl: LOGIN_WINDOW_SECONDS,
    }),
    env.CACHE_KV.put(emailKey, String(nextEmail), {
      expirationTtl: LOGIN_WINDOW_SECONDS,
    }),
  ]);

  if (nextIp >= MAX_LOGIN_FAILURES || nextEmail >= MAX_LOGIN_FAILURES) {
    await writeAuditLog(env.DB, {
      category: "SECURITY",
      level: "WARN",
      action: "LOGIN_RATE_LIMITED",
      message: `Brute-force login threshold reached for ${email}`,
    });
  }
}

export async function clearLoginFailures(
  env: WorkerEnv,
  ip: string,
  email: string
): Promise<void> {
  await Promise.all([
    env.CACHE_KV.delete(`ratelimit:login:ip:${ip}`),
    env.CACHE_KV.delete(`ratelimit:login:email:${email}`),
  ]);
}
