import { describe, expect, it } from "vitest";
import { matchKeywords, stripSpecialCharacters } from "../src/shared/keyword-matcher";

describe("keyword-matcher", () => {
  it("strips emojis and punctuation while preserving unicode letters", () => {
    expect(stripSpecialCharacters("🔥 LINK!! please 🙏")).toBe("LINK please");
    expect(stripSpecialCharacters("Café guide!")).toBe("Café guide");
  });

  it("matches exact whole-word keywords case-insensitively by default", () => {
    expect(matchKeywords("Send me the link please", ["LINK"], { matchMode: "EXACT" })).toEqual({
      matched: true,
      matchedKeyword: "LINK",
    });
    expect(matchKeywords("linking here", ["LINK"], { matchMode: "EXACT" })).toEqual({
      matched: false,
      matchedKeyword: null,
    });
  });

  it("supports contains and case-sensitive modes", () => {
    expect(matchKeywords("linking here", ["LINK"], { matchMode: "CONTAINS" }).matched).toBe(true);
    expect(
      matchKeywords("send link", ["LINK"], { matchMode: "EXACT", caseSensitive: true }).matched
    ).toBe(false);
    expect(
      matchKeywords("send LINK", ["LINK"], { matchMode: "EXACT", caseSensitive: true }).matched
    ).toBe(true);
  });

  it("supports ANY mode and excludeKeywords", () => {
    expect(matchKeywords("awesome reel!", [], { matchMode: "ANY" }).matched).toBe(true);
    expect(
      matchKeywords("not spam LINK", ["LINK"], {
        matchMode: "EXACT",
        excludeKeywords: ["spam"],
      })
    ).toEqual({
      matched: false,
      matchedKeyword: null,
      excludedBy: "spam",
    });
  });
});
