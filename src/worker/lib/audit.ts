import { createDb, auditLogs } from "../../db";
import { randomId, redactSecrets } from "./crypto";

export type AuditCategory =
  | "AUTH"
  | "OAUTH"
  | "CAMPAIGN"
  | "WEBHOOK"
  | "DELIVERY"
  | "CRON"
  | "SECURITY"
  | "ADMIN";

export type AuditLevel = "INFO" | "WARN" | "ERROR";

export async function writeAuditLog(
  d1: D1Database,
  entry: {
    workspaceId?: string | null;
    userId?: string | null;
    category: AuditCategory;
    level?: AuditLevel;
    action: string;
    message: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const db = createDb(d1);
    const safeMessage = redactSecrets(entry.message);
    const safeMetadata = entry.metadata
      ? redactSecrets(JSON.stringify(entry.metadata))
      : null;

    await db.insert(auditLogs).values({
      id: randomId("aud"),
      workspaceId: entry.workspaceId ?? null,
      userId: entry.userId ?? null,
      category: entry.category,
      level: entry.level ?? "INFO",
      action: entry.action,
      message: safeMessage,
      metadataJson: safeMetadata,
      createdAt: Date.now(),
    });
  } catch (err) {
    // Never fail primary request because of audit log write, and never log secrets.
    console.error("[AuditLog] write failed:", err instanceof Error ? err.message : "unknown");
  }
}
