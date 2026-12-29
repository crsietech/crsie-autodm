import { describe, expect, it } from "vitest";
import { BRAND } from "../src/shared/brand";

describe("centralized branding configuration", () => {
  it("contains required CRSIE AutoDM & CRSIE Tech metadata", () => {
    expect(BRAND.appName).toBe("CRSIE AutoDM");
    expect(BRAND.developerName).toBe("Ramesh");
    expect(BRAND.developerBrand).toBe("CRSIE Tech");
    expect(BRAND.officialWebsite).toBe("https://crsie.com/");
    expect(BRAND.repositoryUrl).toBe("https://github.com/crsietech/crsie-autodm");
    expect(BRAND.copyright).toBe("© 2026 CRSIE Tech");
    expect(BRAND.license).toBe("MIT");
    expect(BRAND.tagline).toBe("Free and Open-Source Instagram Automation");
    expect(BRAND.upstream.author).toBe("Anish Raj");
  });
});
