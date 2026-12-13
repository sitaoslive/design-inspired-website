// Autonomous Revenue Agent — deterministic $40,000/mo gap & recovery engine (zero I/O).

import { MONTHLY_REVENUE_TARGET_CENTS } from "./pricing";
import { calculateServiceMarginPct, UNIVERSAL_SERVICE_CATALOGUE } from "./service-catalogue";

export interface RevenueGapSnapshot {
  targetCents: number;
  collectedCents: number;
  mrrCents: number;
  gapCents: number;
  attainmentPct: number;
  recommendedMix: Array<{
    code: string;
    name: string;
    unitsNeeded: number;
    marginPct: number;
  }>;
  recoveryActions: string[];
}

export function analyzeRevenueGap(input: {
  collectedMonthCents: number;
  activeMrrCents: number;
  repliesWaiting: number;
  wowUpgradeEligibleCount: number;
}): RevenueGapSnapshot {
  const targetCents = MONTHLY_REVENUE_TARGET_CENTS;
  const collectedCents = Math.max(0, input.collectedMonthCents);
  const gapCents = Math.max(0, targetCents - collectedCents);
  const attainmentPct =
    targetCents > 0 ? Math.min(100, Math.round((collectedCents / targetCents) * 100)) : 0;

  const recommendedMix = UNIVERSAL_SERVICE_CATALOGUE.map((svc) => ({
    code: svc.code,
    name: svc.name,
    unitsNeeded: gapCents === 0 ? 0 : Math.ceil(gapCents / svc.priceUsdCents),
    marginPct: calculateServiceMarginPct(svc),
  }));

  const recoveryActions: string[] = [];
  if (input.repliesWaiting > 0) {
    recoveryActions.push(
      `Respond to ${input.repliesWaiting} waiting prospect ${input.repliesWaiting === 1 ? "reply" : "replies"} under 1h SLA in Pipeline.`,
    );
  }
  if (input.wowUpgradeEligibleCount > 0) {
    recoveryActions.push(
      `Present $497 Campaign Pack upgrade credit to ${input.wowUpgradeEligibleCount} eligible WOW Reel client(s).`,
    );
  }
  if (gapCents > 0) {
    recoveryActions.push(
      `Focus pipeline on Campaign Packs ($2,497) and Retainers ($3,500/mo) — highest margin & fastest path to close $${(gapCents / 100).toFixed(0)} gap without increasing outreach spam.`,
    );
  } else {
    recoveryActions.push("Monthly $40,000 target achieved — prioritize retention and high-margin retainers.");
  }

  return {
    targetCents,
    collectedCents,
    mrrCents: Math.max(0, input.activeMrrCents),
    gapCents,
    attainmentPct,
    recommendedMix,
    recoveryActions,
  };
}
