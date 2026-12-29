import { z } from "zod";

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|\[?::1\]?|.*\.local|.*\.internal)$/i;

export function isSafeExternalUrl(raw: string): boolean {
  if (!raw || raw.length > 2048) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    if (!parsed.hostname || PRIVATE_OR_LOCAL_HOST_RE.test(parsed.hostname)) {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isSafeExternalUrl, {
    message:
      "URL must use http:// or https:// pointing to a public domain (private/local hosts and unsafe schemes are blocked)",
  });

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be 128 characters or fewer")
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), {
    message: "Password must contain at least one letter and one number",
  });
