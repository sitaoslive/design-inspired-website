import { describe, it, expect } from "vitest";
import { readProviderRequestId, normalizeProviderObservation } from "@/domain/provider-observation";
describe("Provider recovery evidence", () => {
  it("recognizes provider-specific request identifiers and rejects unsafe values", () => {
    expect(readProviderRequestId({ id: "request-123" })).toBe("request-123");
    expect(readProviderRequestId({ request_id: "fal-request_123" })).toBe("fal-request_123");
    expect(readProviderRequestId({ generation_id: "ltx:generation-123" })).toBe(
      "ltx:generation-123",
    );
    expect(readProviderRequestId({ id: "https://example.com" })).toBeNull();
  });
  it("does not claim completion without a result", () => {
    expect(normalizeProviderObservation({ status: "COMPLETED" }).state).toBe("unknown");
    expect(
      normalizeProviderObservation({ status: "COMPLETED", video_url: "http://example.com" }).state,
    ).toBe("unknown");
  });
  it("recognizes a retrieved result without releasing budget", () => {
    expect(
      normalizeProviderObservation(
        { status: "COMPLETED" },
        { images: [{ url: "https://example.com/image.png" }] },
      ).state,
    ).toBe("result_available");
  });
});
