import { describe, expect, it } from "vitest";
import { parseInstagramDaily, parseInstagramProfile } from "@/domain/instagram-insights";

describe("Instagram insights evidence", () => {
  it("checks account identity and preserves missing numbers", () => {
    const input = {
      data: [{ account_id: "123", username: "brand", followers_count: "15", media_count: null }],
    };
    expect(parseInstagramProfile(input, "123").followers_count).toBe(15);
    expect(parseInstagramProfile(input, "123").media_count).toBeNull();
    expect(() => parseInstagramProfile(input, "456")).toThrow();
  });
  it("rejects duplicate days, out-of-range observations and different accounts", () => {
    const row = { account_id: "123", date: "2026-12-10", views: 0, likes: null };
    expect(parseInstagramDaily({ data: [row] }, "123", "2026-12-07", "2026-12-13")[0]?.views).toBe(
      0,
    );
    expect(() =>
      parseInstagramDaily({ data: [row, row] }, "123", "2026-12-07", "2026-12-13"),
    ).toThrow();
    expect(() => parseInstagramDaily({ data: [row] }, "123", "2026-12-11", "2026-12-13")).toThrow();
    expect(() => parseInstagramDaily({ data: [row] }, "456", "2026-12-07", "2026-12-13")).toThrow();
  });
});
