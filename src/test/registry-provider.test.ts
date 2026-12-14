import { describe, expect, it } from "vitest";
import { isDefiniteProviderRejection, registryModelKey } from "@/domain/registry-provider";
import { providerRejectionStatus } from "@/services/registry-routing.server";
import { GatewayError } from "@/services/ai-gateway.server";

describe("TRINITY provider routing", () => {
  it("treats the same model sold by different providers as separate routes", () => {
    expect(registryModelKey("neokens", "model")).not.toBe(registryModelKey("wokey", "model"));
  });

  it("does not treat timeouts, ambiguous responses or 5xx as safe to replay", () => {
    expect(providerRejectionStatus(new Error("timeout"))).toBeNull();
    expect(isDefiniteProviderRejection(502)).toBe(false);
    expect(isDefiniteProviderRejection(429)).toBe(true);
    expect(providerRejectionStatus(new GatewayError("rejected", 402))).toBe(402);
    expect(providerRejectionStatus(new Error("neokens_http_429"))).toBe(429);
  });
});
