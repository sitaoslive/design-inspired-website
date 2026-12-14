import { describe, expect, it } from "vitest";
import { apifyRunObservation, readApifyRun, summarizeApifyDataset } from "@/domain/apify-recovery";

describe("Apify research recovery", () => {
  it("binds the response to the saved run", () => {
    const raw = { data: { id: "Run123", status: "SUCCEEDED", defaultDatasetId: "Dataset123" } };
    expect(() => readApifyRun(raw, "Other456")).toThrow();
    const run = readApifyRun(raw, "Run123");
    expect(apifyRunObservation(run).state).toBe("unknown");
    expect(apifyRunObservation(run, []).state).toBe("result_available");
    expect(apifyRunObservation(run, []).researchSummary).toContain("[]");
  });
  it("extracts bounded evidence, deduplicates and removes unsafe URLs", () => {
    const row = {
      title: "Example",
      url: "https://example.com/page?tracking=abc",
      description: "Public description",
    };
    const rows = [{ organicResults: [row, row, { title: "unsafe", url: "http://example.com" }] }];
    expect(summarizeApifyDataset(rows)).toEqual([
      { title: "Example", url: "https://example.com/page", excerpt: "Public description" },
    ]);
  });
  it("does not confuse failed and pending runs with completed results", () => {
    expect(apifyRunObservation({ id: "Run123", status: "FAILED" }).state).toBe("provider_failed");
    expect(apifyRunObservation({ id: "Run123", status: "RUNNING" }).state).toBe("pending");
  });
});
