import { describe, expect, it } from "vitest";
import { extractResearchEvidence, researchQuerySchema } from "@/domain/apify-research";
describe("Public Apify evidence", () => {
  it("bounds, deduplicates and preserves source links, without contact data", () => {
    const evidence = extractResearchEvidence(
      [
        {
          organicResults: [
            {
              title: "Example brand",
              url: "https://example.com/brand?tracking=1",
              description: "Public product info contact@example.com",
            },
            { title: "Duplicate", url: "https://example.com/brand" },
            { title: "Bad", url: "javascript:alert(1)" },
          ],
        },
      ],
      10,
    );
    expect(evidence).toEqual([
      {
        title: "Example brand",
        url: "https://example.com/brand",
        snippet: "Public product info [contact removed]",
      },
    ]);
  });
  it("rejects credentials and arbitrary input", () => {
    expect(researchQuerySchema.safeParse("market trends cosmetics").success).toBe(true);
    expect(researchQuerySchema.safeParse("search\nmore").success).toBe(false);
    expect(researchQuerySchema.safeParse("API key secret").success).toBe(false);
  });
});
