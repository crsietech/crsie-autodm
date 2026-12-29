import type { QueueJobPayload, WorkspaceRole } from "../shared/types";

export interface WorkerEnv {
  DB: D1Database;
  CACHE_KV: KVNamespace;
  DM_QUEUE: Queue<QueueJobPayload>;
  ASSETS?: Fetcher;

  // Non-secret vars from wrangler.toml
  APP_NAME?: string;
  META_GRAPH_API_VERSION?: string;
  DEFAULT_POLL_INTERVAL_MINUTES?: string;
  DAILY_DM_SAFETY_LIMIT?: string;
  HOURLY_DM_SAFETY_LIMIT?: string;
  DAILY_API_CALL_LIMIT?: string;
  APP_URL?: string;

  // Cloudflare Secrets
  ENCRYPTION_KEY?: string;
  SESSION_SECRET?: string;
  INSTAGRAM_APP_ID?: string;
  INSTAGRAM_APP_SECRET?: string;
  FACEBOOK_APP_ID?: string;
  FACEBOOK_APP_SECRET?: string;
  FACEBOOK_CONFIG_ID?: string;
  WEBHOOK_VERIFY_TOKEN?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  isSuperAdmin: boolean;
}

export interface WorkspaceContext {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
}

export interface AppVariables {
  user?: AuthUser;
  workspace?: WorkspaceContext;
}
