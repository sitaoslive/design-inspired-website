import { describe, expect, it } from "vitest";
import {
  hasActiveStudioGrant,
  resolveStudioAccess,
  serviceKeyForStudio,
  type ContractedServiceGrant,
} from "@/domain/customer-service-entitlements";
import type { CustomerEntitlement } from "@/domain/entitlements";

const noPlan: CustomerEntitlement = {
  planSlug: "spark",
  deliveryModel: "self_service",
  allowedStudios: [],
  allowManualQualitySelection: false,
};
const grant: ContractedServiceGrant = {
  id: "grant-1",
  serviceKey: "cinema_studio",
  allowanceUnits: 5,
  usedUnits: 2,
  remainingUnits: 3,
  periodUnit: "monthly",
  expiresAt: "2027-01-01T00:00:00.000Z",
  reason: "Contracted Cinema production",
};

describe("customer studio service entitlements", () => {
  it("maps all customer-facing studios to stable service keys", () => {
    expect(serviceKeyForStudio("Cinema Studio")).toBe("cinema_studio");
    expect(serviceKeyForStudio("Image Studio")).toBe("image_studio");
    expect(serviceKeyForStudio("Website Studio")).toBe("website_studio");
    expect(serviceKeyForStudio("Campaign Studio")).toBe("campaign_studio");
    expect(serviceKeyForStudio("Social Studio")).toBe("social_studio");
    expect(serviceKeyForStudio("Sound Lab")).toBe("sound_lab");
    expect(serviceKeyForStudio("3D Studio")).toBe("studio_3d");
    expect(serviceKeyForStudio("AI Creative Director")).toBe("creative_director");
    expect(serviceKeyForStudio("Unknown Studio")).toBeNull();
  });

  it("prefers plan access and does not consume an individual grant", () => {
    const plan = { ...noPlan, allowedStudios: ["Cinema Studio"] };
    expect(resolveStudioAccess(plan, [grant], "Cinema Studio")).toEqual({
      allowed: true,
      source: "plan",
    });
  });

  it("allows a valid individual grant when plan access is absent", () => {
    const decision = resolveStudioAccess(
      noPlan,
      [grant],
      "Cinema Studio",
      Date.parse("2026-12-14T00:00:00.000Z"),
    );
    expect(decision.allowed).toBe(true);
    if (decision.allowed && decision.source === "contract")
      expect(decision.grant.remainingUnits).toBe(3);
  });

  it("denies exhausted, expired, unknown and managed-plan studio access", () => {
    expect(
      resolveStudioAccess(noPlan, [{ ...grant, remainingUnits: 0 }], "Cinema Studio").allowed,
    ).toBe(false);
    expect(
      resolveStudioAccess(
        noPlan,
        [{ ...grant, expiresAt: "2026-12-01T00:00:00.000Z" }],
        "Cinema Studio",
      ).allowed,
    ).toBe(false);
    expect(resolveStudioAccess(noPlan, [grant], "Unknown Studio").allowed).toBe(false);
    expect(
      resolveStudioAccess(
        { ...noPlan, allowedStudios: ["Cinema Studio"], deliveryModel: "managed" },
        [],
        "Cinema Studio",
      ).allowed,
    ).toBe(false);
  });

  it("keeps access visibility separate from remaining render units", () => {
    const exhausted = { ...grant, remainingUnits: 0 };
    expect(
      hasActiveStudioGrant([exhausted], "Cinema Studio", Date.parse("2026-12-14T00:00:00.000Z")),
    ).toBe(true);
    expect(resolveStudioAccess(noPlan, [exhausted], "Cinema Studio").allowed).toBe(false);
  });
});
