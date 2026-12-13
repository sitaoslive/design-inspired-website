import { describe, expect, it } from "vitest";
import {
  InvalidTransition,
  moveDeal,
  moveDemo,
  moveMessage,
  moveProject,
  moveProspect,
} from "@/domain/transitions";
import {
  calculateEffectiveHourlyRateCents,
  calculateNetDealCents,
  calculateUpgradeCreditCents,
  WOW_REEL_UPGRADE_CREDIT_CENTS,
} from "@/domain/pricing";
import { computeRemainingQuota, pickProspectsForDailyQuota } from "@/domain/planner";
import { signHmac, verifyHmac } from "@/lib/hmac";

describe("domain/transitions", () => {
  const now = new Date("2026-12-13T12:00:00Z");

  it("allows valid prospect transitions and treats same-state as idempotent no-op", () => {
    expect(moveProspect("new", "qualified", { now })).toBe("qualified");
    expect(moveProspect("qualified", "qualified", { now })).toBe("qualified");
    expect(moveProspect("contacted", "replied", { now })).toBe("replied");
    expect(moveProspect("replied", "lost", { lostReason: "timing", now })).toBe("lost");
  });

  it("rejects forbidden prospect transitions", () => {
    expect(() => moveProspect("new", "won", { now })).toThrow(InvalidTransition);
    expect(() => moveProspect("do_not_contact", "qualified", { now })).toThrow(InvalidTransition);
  });

  it("requires lost_reason when moving to lost", () => {
    expect(() => moveProspect("replied", "lost", { now })).toThrow("lost_reason_required");
  });

  it("enforces 60-day win-back eligibility only for timing losses", () => {
    const fiftyNineDaysAgo = new Date(now.getTime() - 59 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    expect(() =>
      moveProspect("lost", "qualified", {
        lostReason: "timing",
        lostAt: fiftyNineDaysAgo,
        now,
      }),
    ).toThrow("winback_not_eligible");

    expect(() =>
      moveProspect("lost", "qualified", {
        lostReason: "not_interested",
        lostAt: sixtyDaysAgo,
        now,
      }),
    ).toThrow("winback_not_eligible");

    expect(
      moveProspect("lost", "qualified", {
        lostReason: "timing",
        lostAt: sixtyDaysAgo,
        now,
      }),
    ).toBe("qualified");
  });

  it("enforces message legal footer and human approval", () => {
    expect(() => moveMessage("draft", "approved", { footerIncluded: false, approvedBy: "u1" })).toThrow(
      "legal_footer_required",
    );
    expect(() => moveMessage("draft", "approved", { footerIncluded: true, approvedBy: null })).toThrow(
      "human_approval_required",
    );
    expect(moveMessage("draft", "approved", { footerIncluded: true, approvedBy: "u1" })).toBe(
      "approved",
    );
  });

  it("enforces demo, project, and deal state machines", () => {
    expect(moveDemo("queued", "generating")).toBe("generating");
    expect(() => moveDemo("approved", "rejected")).toThrow(InvalidTransition);
    expect(moveProject("in_review", "revision")).toBe("revision");
    expect(() => moveDeal("won", "lost", { lostReason: "other" })).toThrow(InvalidTransition);
  });
});

describe("domain/pricing", () => {
  it("applies WOW Reel upgrade credit within 14 days for campaign_pack", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    const fifteenDaysAgo = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);

    expect(
      calculateUpgradeCreditCents({
        offerCode: "campaign_pack",
        priceUsdCents: 149_000,
        wowReelPurchasedAt: tenDaysAgo,
        now,
      }),
    ).toBe(WOW_REEL_UPGRADE_CREDIT_CENTS);

    expect(
      calculateUpgradeCreditCents({
        offerCode: "campaign_pack",
        priceUsdCents: 149_000,
        wowReelPurchasedAt: fifteenDaysAgo,
        now,
      }),
    ).toBe(0);

    expect(calculateNetDealCents(149_000, WOW_REEL_UPGRADE_CREDIT_CENTS)).toBe(99_300);
    expect(calculateEffectiveHourlyRateCents(149_000, 7200)).toBe(74_500);
  });
});

describe("domain/planner", () => {
  it("picks top-scored qualified prospects up to quota + 1-day carry-over", () => {
    expect(
      computeRemainingQuota({
        dailyQuota: 5,
        demosAlreadyPlannedToday: 2,
        unmetFromYesterday: 8,
      }),
    ).toBe(8);

    const picked = pickProspectsForDailyQuota({
      dailyQuota: 2,
      demosAlreadyPlannedToday: 0,
      unmetFromYesterday: 0,
      candidates: [
        { id: "a", totalScore: 10, createdAt: "2026-12-10T00:00:00Z", status: "qualified" },
        { id: "b", totalScore: 13, createdAt: "2026-12-11T00:00:00Z", status: "qualified" },
        { id: "c", totalScore: 15, createdAt: "2026-12-12T00:00:00Z", status: "qualified" },
        { id: "d", totalScore: 14, createdAt: "2026-12-12T00:00:00Z", status: "new" },
      ],
    });
    expect(picked.map((p) => p.id)).toEqual(["c", "b"]);
  });
});

describe("lib/hmac", () => {
  it("signs and verifies payloads and rejects tampered or expired requests", async () => {
    const secret = "test_secret_12345";
    const body = JSON.stringify({ job_id: "123", status: "succeeded" });
    const now = 1_700_000_000;
    const sig = await signHmac(body, secret, now);

    expect(await verifyHmac(sig, body, secret, 300, now + 60)).toBe(true);
    expect(await verifyHmac(sig, `${body} `, secret, 300, now + 60)).toBe(false);
    expect(await verifyHmac(sig, body, secret, 300, now + 301)).toBe(false);
    expect(await verifyHmac(null, body, secret, 300, now)).toBe(false);
  });
});
