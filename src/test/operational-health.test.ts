import { describe, expect, it } from "vitest";
import { workerOutcomeOk } from "@/services/operational-health.server";

describe("Worker health", () => {
  it("does not report a nested production failure as healthy", () => {
    expect(
      workerOutcomeOk("nexus", { status: "fulfilled", value: { productionFailed: true } }),
    ).toBe(false);
    expect(
      workerOutcomeOk("nexus", {
        status: "fulfilled",
        value: { productionFailed: false, pollFailed: false },
      }),
    ).toBe(true);
    expect(workerOutcomeOk("social", { status: "rejected", reason: "failed" })).toBe(false);
    expect(workerOutcomeOk("nexus", undefined)).toBe(false);
  });
});
