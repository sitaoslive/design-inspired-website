import { describe, expect, it } from "vitest";
import { extractChannelMessages, isOptOut } from "@/domain/channel-sales";

describe("Channel inbound authority", () => {
  it("only accepts inbound text for the configured account and skips echoes", () => {
    const event = {
      object: "page",
      entry: [
        {
          id: "123",
          messaging: [
            {
              sender: { id: "456" },
              recipient: { id: "123" },
              timestamp: 1760000000000,
              message: { mid: "m1", text: "I need a website" },
            },
            {
              sender: { id: "456" },
              recipient: { id: "123" },
              timestamp: 1760000000000,
              message: { mid: "m2", text: "Echo", is_echo: true },
            },
          ],
        },
      ],
    };
    expect(extractChannelMessages(event, { messenger: "123" })).toHaveLength(1);
    expect(extractChannelMessages(event, { messenger: "999" })).toHaveLength(0);
  });
  it("recognizes clear opt-out requests", () => {
    expect(isOptOut("STOP")).toBe(true);
    expect(isOptOut("No me escribas")).toBe(true);
    expect(isOptOut("Can we stop using the old logo?")).toBe(false);
  });
});
