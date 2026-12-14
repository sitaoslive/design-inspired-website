import { describe, expect, it } from "vitest";
import { matchIndustryTemplate, routeUniversalCreativeRequest } from "@/domain/industry-templates";
import { assertStudioEntitlement, resolvePlanEntitlement } from "@/domain/entitlements";
import {
  buildCustomerNotifications,
  calculateServiceMarginPct,
  UNIVERSAL_SERVICE_CATALOGUE,
} from "@/domain/service-catalogue";
import {
  calculateNetDealCents,
  calculateUpgradeCreditCents,
  WOW_REEL_UPGRADE_CREDIT_CENTS,
} from "@/domain/pricing";
import { getRecipesForStudio } from "@/domain/creative-recipes";
import { getStudioCreditCost } from "@/lib/studio-pricing";
import {
  chainSceneContinuityFrames,
  evaluateDeterministicAssetQuality,
} from "@/services/continuity.server";
import { isSafePublicWebsiteUrl } from "@/lib/studios.server";
import { signHmac, verifyHmac } from "@/lib/hmac";

describe("Full Customer Journey & n8n Signature Wiring", () => {
  it("1. Onboarding -> Universal Creative Request -> Industry Template -> Recipe", () => {
    expect(isSafePublicWebsiteUrl("https://example.com").hostname).toBe("example.com");
    expect(() => isSafePublicWebsiteUrl("http://127.0.0.1:8080")).toThrow();

    const industry = matchIndustryTemplate("Luxury Bistro Restaurant");
    expect(industry.id).toBe("restaurants");
    expect(industry.recommendations.length).toBeGreaterThanOrEqual(3);

    const routed = routeUniversalCreativeRequest("Create a luxury commercial for my restaurant");
    expect(routed.studio).toBe("Cinema Studio");
    expect(routed.qualityMode).toBe("CINEMA");

    const recipes = getRecipesForStudio(routed.studio);
    expect(recipes.length).toBeGreaterThanOrEqual(2);
  });

  it("2. Notifications -> Entitlements -> Credit Pricing -> Quality Gate -> Continuity", () => {
    const alerts = buildCustomerNotifications({
      creditsBalance: 8,
      hasBrandDna: false,
      projectCount: 0,
    });
    expect(alerts).toHaveLength(3);

    const spark = resolvePlanEntitlement("spark");
    expect(assertStudioEntitlement(spark, "Image Studio").allowed).toBe(true);
    expect(assertStudioEntitlement(spark, "Cinema Studio").allowed).toBe(false);

    const director = resolvePlanEntitlement("director");
    expect(assertStudioEntitlement(director, "Cinema Studio").allowed).toBe(true);
    expect(getStudioCreditCost("Cinema Studio")).toBeGreaterThan(0);

    const qualityOk = evaluateDeterministicAssetQuality({
      studio: "Cinema Studio",
      content:
        "Scene 1: Warm tungsten key light across matte espresso crema, slow 35mm dolly push.",
    });
    expect(qualityOk.passed).toBe(true);

    const chained = chainSceneContinuityFrames([
      {
        sceneNumber: 1,
        title: "Open",
        prompt: "Wide establishing shot",
        durationSec: 5,
        status: "planned",
      },
      {
        sceneNumber: 2,
        title: "Hero",
        prompt: "Macro product reveal",
        durationSec: 5,
        status: "planned",
      },
    ]);
    expect(chained[1]?.startFrameRef).toBe(chained[0]?.endFrameRef);
  });

  it("3. Agency Upgrade Credit ($497 WOW Reel) & Service Catalogue Margin Integrity", () => {
    const purchasedAt = new Date("2026-12-05T12:00:00Z");
    const now = new Date("2026-12-13T12:00:00Z");
    const credit = calculateUpgradeCreditCents({
      offerCode: "campaign_pack",
      priceUsdCents: 249_700,
      wowReelPurchasedAt: purchasedAt,
      now,
    });
    expect(credit).toBe(WOW_REEL_UPGRADE_CREDIT_CENTS);
    expect(calculateNetDealCents(249_700, credit)).toBe(200_000);

    for (const item of UNIVERSAL_SERVICE_CATALOGUE) {
      expect(calculateServiceMarginPct(item)).toBeGreaterThan(80);
    }
  });

  it("4. n8n Webhook HMAC Signing & Verification Round-Trip", async () => {
    const payload = JSON.stringify({
      job_id: "00000000-0000-0000-0000-000000000001",
      kind: "research.run",
      workspace_id: "00000000-0000-0000-0000-000000000002",
    });
    const secret = "test_n8n_hmac_secret_value";
    const sig = await signHmac(payload, secret);
    expect(await verifyHmac(sig, payload, secret)).toBe(true);
    expect(await verifyHmac(sig, `${payload}tamper`, secret)).toBe(false);
    expect(await verifyHmac(sig, payload, "")).toBe(false);
  });
});
