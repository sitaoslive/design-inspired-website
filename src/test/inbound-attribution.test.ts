import { describe, expect, it } from "vitest";
import { cleanAttribution } from "@/domain/inbound-attribution";

describe("inbound attribution", () => {
  it("keeps bounded campaign tags and discards personal fields and URLs", () => {
    expect(
      cleanAttribution({
        utm_source: "Instagram",
        utm_campaign: "Launch 1",
        email: "person@example.com",
        utm_content: "https://example.com",
      }),
    ).toEqual({ utm_source: "instagram", utm_campaign: "launch 1" });
  });
});
