import { describe, expect, it } from "vitest";
import {
  advanceInstagramState,
  approvedMediaUrl,
  initialInstagramState,
  instagramPlanSchema,
  nextInstagramCommand,
  readInstagramMetric,
  stableInstagramJobId,
} from "@/domain/instagram-publication";
import { socialLearningContext } from "@/domain/social-learning";

const now = "2026-12-14T12:00:00.000Z";
const plan = instagramPlanSchema.parse({
  assetId: "a3c63d40-c881-4e8f-bd64-2e8ee0a264de",
  revision: 1,
  assetIndex: 0,
  accountId: "123",
  format: "instagram_carousel",
  caption: "See the difference.",
  concept: "Product demonstration",
  hook: "Same product. Different perception.",
  objective: "awareness",
  mediaUrls: ["https://media.example.com/a.jpg", "https://media.example.com/b.jpg"],
  altTexts: ["Product before", "Product after"],
  scheduledAt: now,
  approvedAt: now,
});

describe("Instagram production publication", () => {
  it("publishes only after all children and the parent are ready", () => {
    let state = initialInstagramState(plan);
    for (const id of ["10", "11"]) {
      const command = nextInstagramCommand(plan, state);
      expect(command.kind).toBe("create");
      state = advanceInstagramState(plan, state, command, { id }, now);
    }
    for (let i = 0; i < 2; i++) {
      const command = nextInstagramCommand(plan, state);
      expect(command.kind).toBe("poll");
      state = advanceInstagramState(plan, state, command, { status: "FINISHED" }, now);
    }
    let command = nextInstagramCommand(plan, state);
    expect(command.kind).toBe("create");
    state = advanceInstagramState(plan, state, command, { id: "12" }, now);
    command = nextInstagramCommand(plan, state);
    expect(command.kind).toBe("poll");
    state = advanceInstagramState(plan, state, command, { status: "IN_PROGRESS" }, now);
    expect(nextInstagramCommand(plan, state).kind).toBe("poll");
    state = advanceInstagramState(plan, state, command, { status: "FINISHED" }, now);
    command = nextInstagramCommand(plan, state);
    expect(command.kind).toBe("publish");
    state = advanceInstagramState(plan, state, command, { id: "13" }, now);
    expect(state.mediaId).toBe("13");
    expect(() => nextInstagramCommand(plan, state)).toThrow();
  });

  it("uses approved HTTPS hosts and distinguishes missing insights from zero", async () => {
    expect(() =>
      approvedMediaUrl("https://media.example.com.evil.test/a.jpg", ["media.example.com"]),
    ).toThrow();
    expect(approvedMediaUrl(plan.mediaUrls[0]!, ["media.example.com"])).toBe(plan.mediaUrls[0]);
    expect(readInstagramMetric({ data: [] })).toBeNull();
    expect(readInstagramMetric({ data: [{ values: [{ value: 0 }] }] })).toBe(0);
    expect(await stableInstagramJobId("owner", plan.assetId, 1, 0)).toBe(
      await stableInstagramJobId("owner", plan.assetId, 1, 0),
    );
    expect(await stableInstagramJobId("owner", plan.assetId, 2, 0)).not.toBe(
      await stableInstagramJobId("owner", plan.assetId, 1, 0),
    );
  });

  it("learns only from comparable observed cohorts and not missing or insufficient data", () => {
    const items = [10, 20, 30].map((shares, index) => ({
      plan: { ...plan, hook: "Hook " + index },
      mediaId: String(index),
      observations: [
        {
          windowHours: 24 as const,
          capturedAt: now,
          actualAgeHours: 24,
          reach: 1000,
          shares,
          saved: 10,
          views: 1400,
        },
      ],
    }));
    expect(socialLearningContext(items.slice(0, 2))).toContain("No sufficient");
    expect(socialLearningContext(items)).toContain("Hook 2");
    expect(socialLearningContext(items)).toContain("not causal");
  });
});
