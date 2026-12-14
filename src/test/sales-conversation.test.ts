import { describe, expect, it } from "vitest";
import { buildSalesConversation } from "@/domain/sales-conversation";

describe("Sales conversation evidence", () => {
  it("uses chronological inbound history without treating unsent drafts as promises", () => {
    const old = {
      body: "Need a website",
      draft: "Tell me about your company",
      status: "sent",
      received_at: "2026-12-13T12:00:00Z",
    };
    const next = {
      body: "We sell coffee",
      draft: "UNAPPROVED",
      status: "draft",
      received_at: "2026-12-13T12:01:00Z",
    };
    const result = buildSalesConversation([next, old]);
    expect(result.map((r) => r.inbound)).toEqual(["Need a website", "We sell coffee"]);
    expect(result[0]?.acceptedReply).toBe("Tell me about your company");
    expect(result[1]?.acceptedReply).toBeNull();
  });
  it("limits history and rejects malformed entries", () => {
    const row = {
      body: "x".repeat(1000),
      draft: null,
      status: "new",
      received_at: "2026-12-13T12:00:00Z",
    };
    const result = buildSalesConversation([{}, ...Array.from({ length: 10 }, () => row)]);
    expect(result).toHaveLength(7);
    expect(result[0]?.inbound).toHaveLength(700);
  });
});
