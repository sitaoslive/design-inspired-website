import { describe, expect, it } from "vitest";
import {
  buildResearchCacheFingerprint,
  normalizeResearchRecord,
  sanitizeUntrustedScrapedText,
} from "@/services/research.server";

describe("paid research normalization and reuse keys", () => {
  it("normalizes public HTTPS company results and removes tracking parameters", () => {
    const record = normalizeResearchRecord({
      url: "https://www.example.com/about?utm_source=search",
      title: "Example Brand | Official website",
      snippet: "Premium skincare for modern customers.",
    });
    expect(record).toEqual({
      source_url: "https://www.example.com/about",
      domain: "example.com",
      company_name: "Example Brand",
      title: "Example Brand | Official website",
      snippet: "Premium skincare for modern customers.",
    });
  });

  it("rejects non-HTTPS, credentialed, local and private-network URLs", () => {
    for (const url of [
      "http://example.com",
      "https://user:secret@example.com",
      "https://localhost/about",
      "https://127.0.0.1/admin",
      "https://10.0.0.5/private",
      "https://172.20.0.4/internal",
      "https://192.168.1.4/admin",
      "https://169.254.169.254/latest",
      "https://company.local",
      "https://company.internal",
    ]) {
      expect(normalizeResearchRecord({ url, title: "Company" })).toBeNull();
    }
  });

  it("sanitizes untrusted scraped text before it is persisted or shown", () => {
    const clean = sanitizeUntrustedScrapedText(
      "A useful company description.<script>alert('x')</script> More information.",
    );
    expect(clean).not.toContain("<script>");
    expect(clean).not.toContain("alert('x')");
    expect(clean).toContain("A useful company description.");
  });

  it("uses exact segment, query, country, city and target size for cache identity", () => {
    const base = {
      segment: "ecommerce",
      query: " premium   skincare brands ",
      city: "Miami",
      countryCode: "us",
      limit: 20,
    };
    const fingerprint = buildResearchCacheFingerprint(base);
    expect(buildResearchCacheFingerprint({ ...base, query: "premium skincare brands" })).toBe(
      fingerprint,
    );
    expect(buildResearchCacheFingerprint({ ...base, countryCode: "co" })).not.toBe(fingerprint);
    expect(buildResearchCacheFingerprint({ ...base, city: "Bogota" })).not.toBe(fingerprint);
    expect(buildResearchCacheFingerprint({ ...base, limit: 30 })).not.toBe(fingerprint);
    expect(buildResearchCacheFingerprint({ ...base, segment: "saas" })).not.toBe(fingerprint);
  });
});
