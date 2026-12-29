import { describe, expect, it } from "vitest";
import {
  createSignedOAuthState,
  decryptSecret,
  encryptSecret,
  hashPassword,
  hmacSha256Hex,
  redactSecrets,
  verifyPassword,
  verifySignedOAuthState,
  verifyWebhookHmac,
} from "../src/worker/lib/crypto";

const TEST_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("crypto utilities (Web Crypto)", () => {
  it("encrypts and decrypts Instagram access tokens using AES-256-GCM", async () => {
    const token = "IGAA_test_long_lived_token_12345";
    const encrypted = await encryptSecret(token, TEST_KEY);
    expect(encrypted).not.toContain(token);
    const decrypted = await decryptSecret(encrypted, TEST_KEY);
    expect(decrypted).toBe(token);
  });

  it("rejects decryption with a wrong key", async () => {
    const encrypted = await encryptSecret("secret-token", TEST_KEY);
    const wrongKey =
      "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    await expect(decryptSecret(encrypted, wrongKey)).rejects.toThrow();
  });

  it("hashes and verifies passwords with PBKDF2-SHA256", async () => {
    const hash = await hashPassword("super-secure-password");
    expect(await verifyPassword("super-secure-password", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("verifies Meta webhook X-Hub-Signature-256", async () => {
    const body = JSON.stringify({ object: "instagram", entry: [] });
    const secret = "fb_app_secret_123";
    const sig = `sha256=${await hmacSha256Hex(secret, body)}`;
    expect(await verifyWebhookHmac(body, sig, secret)).toBe(true);
    expect(await verifyWebhookHmac(body, "sha256=deadbeef", secret)).toBe(false);
  });

  it("signs and verifies OAuth state", async () => {
    const state = await createSignedOAuthState(
      { workspaceId: "ws_1", userId: "usr_1", ts: Date.now() },
      "session_secret_value"
    );
    const parsed = await verifySignedOAuthState(state, "session_secret_value");
    expect(parsed?.workspaceId).toBe("ws_1");
    expect(await verifySignedOAuthState(`${state}x`, "session_secret_value")).toBeNull();
  });

  it("redacts tokens and secrets from log strings", () => {
    const raw = "Failed GET /me?access_token=IGAAxyz123 with Bearer tok_999";
    const cleaned = redactSecrets(raw);
    expect(cleaned).not.toContain("IGAAxyz123");
    expect(cleaned).not.toContain("tok_999");
  });
});
