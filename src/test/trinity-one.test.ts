import { describe, expect, it } from "vitest";
import {
  matchIndustryTemplate,
  routeUniversalCreativeRequest,
} from "@/domain/industry-templates";
import { isSafePublicWebsiteUrl } from "@/lib/studios.server";
import {
  buildCustomerNotifications,
  calculateServiceMarginPct,
  UNIVERSAL_SERVICE_CATALOGUE,
} from "@/domain/service-catalogue";
import { analyzeRevenueGap } from "@/domain/revenue-agent";
import { getRecipesForStudio } from "@/domain/creative-recipes";
import { assertStudioEntitlement, resolvePlanEntitlement } from "@/domain/entitlements";

describe("Trinity One — Personalisation, Universal Routing & SSRF Guards", () => {
  it("matches industry templates dynamically for restaurants, hotels, real estate, and fashion", () => {
    expect(matchIndustryTemplate("Fine dining restaurant").id).toBe("restaurants");
    expect(matchIndustryTemplate("real_estate").id).toBe("real_estate");
    expect(matchIndustryTemplate("accounting consultancy").id).toBe("general");
    expect(matchIndustryTemplate("Boutique luxury hotel").id).toBe("hotels");
    expect(matchIndustryTemplate("Architectural real estate").id).toBe("real_estate");
    expect(matchIndustryTemplate("Luxury skincare & fashion").id).toBe("fashion");
  });

  it("routes universal creative requests to the right studio and quality mode", () => {
    const vid = routeUniversalCreativeRequest("Create a luxury commercial for my restaurant");
    expect(vid.studio).toBe("Cinema Studio");
    expect(vid.qualityMode).toBe("CINEMA");

    const web = routeUniversalCreativeRequest("Build a website for my new hotel");
    expect(web.studio).toBe("Website Studio");

    const camp = routeUniversalCreativeRequest("Create a campaign for our summer collection");
    expect(camp.studio).toBe("Campaign Studio");

    const img = routeUniversalCreativeRequest("Generate product photography for our bottles");
    expect(img.studio).toBe("Image Studio");
  });

  it("blocks private/local URLs in Website Brand DNA extractor (SSRF protection)", () => {
    expect(() => isSafePublicWebsiteUrl("http://localhost:3000")).toThrow();
    expect(() => isSafePublicWebsiteUrl("http://127.0.0.1/admin")).toThrow();
    expect(() => isSafePublicWebsiteUrl("http://169.254.169.254/latest/meta-data")).toThrow();
    expect(() => isSafePublicWebsiteUrl("file:///etc/passwd")).toThrow();
    expect(isSafePublicWebsiteUrl("https://trinityai.studio").hostname).toBe("trinityai.studio");
  });

  it("computes service catalogue margins and customer notifications deterministically", () => {
    for (const item of UNIVERSAL_SERVICE_CATALOGUE) {
      expect(calculateServiceMarginPct(item)).toBeGreaterThan(80);
    }
    const alerts = buildCustomerNotifications({
      creditsBalance: 5,
      hasBrandDna: false,
      projectCount: 0,
    });
    expect(alerts.map((a) => a.id)).toEqual(["low_credits", "missing_dna", "first_project"]);
  });

  it("calculates $40,000/mo revenue gap and returns studio creative recipes", () => {
    const rev = analyzeRevenueGap({
      collectedMonthCents: 1_000_000,
      activeMrrCents: 350_000,
      repliesWaiting: 2,
      wowUpgradeEligibleCount: 1,
    });
    expect(rev.targetCents).toBe(4_000_000);
    expect(rev.gapCents).toBe(3_000_000);
    expect(rev.attainmentPct).toBe(25);
    expect(rev.recoveryActions.length).toBeGreaterThanOrEqual(2);

    expect(getRecipesForStudio("Cinema Studio").length).toBeGreaterThanOrEqual(2);
  });

  it("enforces server-side studio entitlements per plan and delivery model", () => {
    const spark = resolvePlanEntitlement("spark");
    expect(assertStudioEntitlement(spark, "Image Studio").allowed).toBe(true);
    expect(assertStudioEntitlement(spark, "AI Creative Director").allowed).toBe(true);
    expect(assertStudioEntitlement(spark, "Cinema Studio").allowed).toBe(false);

    const director = resolvePlanEntitlement("director");
    expect(assertStudioEntitlement(director, "Cinema Studio").allowed).toBe(true);

    const managed = { ...director, deliveryModel: "managed" as const };
    expect(assertStudioEntitlement(managed, "Image Studio").allowed).toBe(false);
  });
});
