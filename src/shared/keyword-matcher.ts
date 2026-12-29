import type { MatchMode } from "./types";

/**
 * Keyword Matcher (migrated from im-anishraj/instagram-comment-to-dm)
 *
 * Supports:
 * - Case-insensitive (default) or case-sensitive matching
 * - EXACT (whole-word/phrase boundary), CONTAINS (substring), or ANY (all non-empty comments)
 * - Multi-keyword OR matching with optional exclude keywords
 * - Unicode & emoji normalization
 */
export interface KeywordMatchResult {
  matched: boolean;
  matchedKeyword: string | null;
  excludedBy?: string | null;
}

export function stripSpecialCharacters(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\uFE00-\uFE0F\u20E3]/gu, "")
    .replace(/[^\p{L}\p{N}\p{M}_]+/gu, " ")
    .trim();
}

export function matchKeywords(
  commentText: string,
  keywords: string[],
  options: {
    matchMode?: MatchMode;
    caseSensitive?: boolean;
    excludeKeywords?: string[];
  } = {}
): KeywordMatchResult {
  const matchMode = options.matchMode ?? "EXACT";
  const caseSensitive = options.caseSensitive ?? false;
  const excludeKeywords = options.excludeKeywords ?? [];

  if (!commentText || !commentText.trim()) {
    return { matched: false, matchedKeyword: null };
  }

  const normalized = stripSpecialCharacters(commentText);
  const haystack = caseSensitive ? normalized : normalized.toLowerCase();

  for (const excluded of excludeKeywords) {
    const cleanExcluded = stripSpecialCharacters(excluded);
    if (!cleanExcluded) continue;
    const needle = caseSensitive ? cleanExcluded : cleanExcluded.toLowerCase();
    if (` ${haystack} `.includes(` ${needle} `)) {
      return { matched: false, matchedKeyword: null, excludedBy: excluded };
    }
  }

  if (matchMode === "ANY") {
    return { matched: true, matchedKeyword: "*" };
  }

  if (keywords.length === 0 || !haystack) {
    return { matched: false, matchedKeyword: null };
  }

  for (const keyword of keywords) {
    const cleanKeyword = stripSpecialCharacters(keyword);
    if (!cleanKeyword) continue;

    const needle = caseSensitive ? cleanKeyword : cleanKeyword.toLowerCase();
    if (matchMode === "EXACT") {
      if (` ${haystack} `.includes(` ${needle} `)) {
        return { matched: true, matchedKeyword: keyword };
      }
    } else {
      if (haystack.includes(needle)) {
        return { matched: true, matchedKeyword: keyword };
      }
    }
  }

  return { matched: false, matchedKeyword: null };
}
