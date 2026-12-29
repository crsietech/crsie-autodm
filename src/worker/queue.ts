import { eq } from "drizzle-orm";
import { createDb, deliveryJobs } from "../db";
import type { QueueJobPayload } from "../shared/types";
import { executeDeliveryJob, RetryableJobError } from "./services/workflow-engine";
import type { WorkerEnv } from "./types";

const EXPONENTIAL_BACKOFF_SECONDS = [60, 300, 900];

export async function handleQueueBatch(
  batch: MessageBatch<QueueJobPayload>,
  env: WorkerEnv
): Promise<void> {
  const db = createDb(env.DB);

  for (const message of batch.messages) {
    try {
      await executeDeliveryJob(env, message.body);
      message.ack();
    } catch (err) {
      if (err instanceof RetryableJobError) {
        const attemptIdx = Math.min(
          Math.max(message.attempts - 1, 0),
          EXPONENTIAL_BACKOFF_SECONDS.length - 1
        );
        const delaySeconds = Math.max(
          err.delaySeconds,
          EXPONENTIAL_BACKOFF_SECONDS[attemptIdx]
        );
        if (message.attempts < 3) {
          message.retry({ delaySeconds });
        } else {
          await db
            .update(deliveryJobs)
            .set({
              status: "DEAD_LETTER",
              lastError: `Max retries exhausted: ${err.message}`,
              updatedAt: Date.now(),
            })
            .where(eq(deliveryJobs.id, message.body.jobId));
          message.ack();
        }
      } else {
        // Non-retryable or already recorded failure -> ack so queue doesn't spin
        message.ack();
      }
    }
  }
}
