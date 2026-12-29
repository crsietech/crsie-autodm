/**
 * Pure Web Crypto utilities for Cloudflare Workers:
 * - AES-256-GCM token encryption/decryption
 * - PBKDF2-SHA256 password hashing & constant-time verification
 * - HMAC-SHA256 webhook & OAuth state verification
 * - Secret/token redaction for safe logging
 */

const AES_IV_BYTES = 12;
const PBKDF2_ITERATIONS = 100_000;

function hexToBytes(hex: string): Uint8Array {
  if (!/^[a-f0-9]+$/i.test(hex) || hex.length % 2 !== 0) {
    throw new Error("Invalid hex string");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + "=".repeat(padLen));
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function randomId(prefix?: string): string {
  const id = crypto.randomUUID().replace(/-/g, "");
  return prefix ? `${prefix}_${id}` : id;
}

export function randomSlug(length = 10): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", toBufferSource(data));
  return bytesToHex(new Uint8Array(digest));
}

async function importAesKey(encryptionKeyHex: string): Promise<CryptoKey> {
  if (!/^[a-f0-9]{64}$/i.test(encryptionKeyHex)) {
    throw new Error("ENCRYPTION_KEY must be a 64-character hex string (32 bytes)");
  }
  return crypto.subtle.importKey(
    "raw",
    toBufferSource(hexToBytes(encryptionKeyHex)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptSecret(
  plaintext: string,
  encryptionKeyHex: string
): Promise<string> {
  const key = await importAesKey(encryptionKeyHex);
  const iv = new Uint8Array(AES_IV_BYTES);
  crypto.getRandomValues(iv);

  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toBufferSource(iv) },
    key,
    toBufferSource(encoded)
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);

  return bytesToBase64(combined);
}

export async function decryptSecret(
  encryptedBase64: string,
  encryptionKeyHex: string
): Promise<string> {
  const key = await importAesKey(encryptionKeyHex);
  const combined = base64ToBytes(encryptedBase64);
  if (combined.length <= AES_IV_BYTES + 16) {
    throw new Error("Corrupted ciphertext");
  }
  const iv = combined.subarray(0, AES_IV_BYTES);
  const ciphertext = combined.subarray(AES_IV_BYTES);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toBufferSource(iv) },
    key,
    toBufferSource(ciphertext)
  );
  return new TextDecoder().decode(plainBuffer);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toBufferSource(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(
    new Uint8Array(bits)
  )}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;

  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toBufferSource(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return timingSafeEqualBytes(new Uint8Array(bits), expected);
}

export async function hmacSha256Hex(
  secret: string,
  payload: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  );
  return bytesToHex(new Uint8Array(sig));
}

export async function verifyWebhookHmac(
  payload: string,
  signatureHeader: string | null,
  appSecret: string
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const expected = `sha256=${await hmacSha256Hex(appSecret, payload)}`;
  const a = new TextEncoder().encode(signatureHeader);
  const b = new TextEncoder().encode(expected);
  return timingSafeEqualBytes(a, b);
}

export interface OAuthStatePayload {
  workspaceId: string;
  userId: string;
  ts: number;
  mode?: "ig" | "unified";
}

export async function createSignedOAuthState(
  payload: OAuthStatePayload,
  sessionSecret: string
): Promise<string> {
  const encoded = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );
  const sigHex = await hmacSha256Hex(sessionSecret, encoded);
  return `${encoded}.${sigHex}`;
}

export async function verifySignedOAuthState(
  state: string | null,
  sessionSecret: string,
  maxAgeMs = 10 * 60 * 1000
): Promise<OAuthStatePayload | null> {
  if (!state) return null;
  const [encoded, sigHex] = state.split(".");
  if (!encoded || !sigHex) return null;

  const expectedHex = await hmacSha256Hex(sessionSecret, encoded);
  const a = new TextEncoder().encode(sigHex);
  const b = new TextEncoder().encode(expectedHex);
  if (!timingSafeEqualBytes(a, b)) return null;

  try {
    const parsed = JSON.parse(
      new TextDecoder().decode(fromBase64Url(encoded))
    ) as OAuthStatePayload;
    if (!parsed.workspaceId || !parsed.userId || Date.now() - parsed.ts > maxAgeMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function redactSecrets(input: string): string {
  return input
    .replace(/(access_token|token|secret|authorization)=([^&\s]+)/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/IGAA[A-Za-z0-9._-]+/g, "[IG_TOKEN_REDACTED]")
    .replace(/EA[A-Za-z0-9]{20,}/g, "[META_TOKEN_REDACTED]");
}
