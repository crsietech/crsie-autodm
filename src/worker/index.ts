import { Hono } from "hono";
import type { QueueJobPayload } from "../shared/types";
import { handleCronSchedule } from "./cron";
import { redactSecrets } from "./lib/crypto";
import {
  applySecurityHeaders,
  bodySizeGuard,
  csrfAndCorsGuard,
} from "./lib/security";
import { handleQueueBatch } from "./queue";
import authRoutes from "./routes/auth";
import campaignRoutes from "./routes/campaigns";
import dashboardRoutes from "./routes/dashboard";
import igRoutes from "./routes/instagram";
import publicRoutes from "./routes/public";
import type { AppVariables, WorkerEnv } from "./types";

const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  await next();
  applySecurityHeaders(c);
});

app.use("/api/*", bodySizeGuard);
app.use("/api/*", csrfAndCorsGuard);

app.onError((err, c) => {
  const safeMsg = redactSecrets(err instanceof Error ? err.message : "Internal error");
  console.error("[Worker Error]", safeMsg);
  return c.json(
    { success: false, error: "Internal server error" },
    500
  );
});

app.route("/", publicRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/instagram", igRoutes);
app.route("/api/campaigns", campaignRoutes);
app.route("/api", dashboardRoutes);

// Fallback for non-API routes: delegate to Cloudflare Static Assets (SPA)
app.all("*", async (c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ success: false, error: "Not found" }, 404);
  }
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("CRSIE AutoDM Worker API running", 200);
});

export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<QueueJobPayload>, env: WorkerEnv) {
    await handleQueueBatch(batch, env);
  },
  async scheduled(
    _controller: ScheduledController,
    env: WorkerEnv,
    ctx: ExecutionContext
  ) {
    ctx.waitUntil(handleCronSchedule(env));
  },
};
