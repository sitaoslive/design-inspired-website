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
      `Review catalogue offers against available delivery capacity and verified conversion rates to address the ${(gapCents / 100).toFixed(0)} gap. Do not treat estimated margins as realized profit.`,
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

/** Capacity-constrained scenario, not a revenue forecast or authorization to sell. */
export function planRevenueRecovery(input: {
  gapCents: number;
  availableUnits: Readonly<Record<string, number>>;
  minimumMarginPct?: number;
}) {
  if (!Number.isSafeInteger(input.gapCents) || input.gapCents < 0) throw new Error("Invalid revenue gap");
  let remaining = input.gapCents;
  const allocations: Array<{ code: string; units: number; potentialRevenueCents: number; estimatedCostCents: number }> = [];
  const offers = [...UNIVERSAL_SERVICE_CATALOGUE].filter(s => s.priceUsdCents > 0 && calculateServiceMarginPct(s) >= (input.minimumMarginPct ?? 65))
    .sort((a,b) => calculateServiceMarginPct(b)-calculateServiceMarginPct(a) || b.priceUsdCents-a.priceUsdCents);
  for (const offer of offers) {
    const capacity = input.availableUnits[offer.code] ?? 0;
    if (!Number.isSafeInteger(capacity) || capacity < 0) throw new Error("Invalid delivery capacity");
    const units = Math.min(capacity, Math.ceil(remaining / offer.priceUsdCents));
    if (!units) continue;
    const potentialRevenueCents = units * offer.priceUsdCents;
    allocations.push({ code: offer.code, units, potentialRevenueCents, estimatedCostCents: units * offer.estimatedInternalCostCents });
    remaining = Math.max(0, remaining - potentialRevenueCents);
  }
  return { allocations, uncoveredGapCents: remaining, potentialRevenueCents: allocations.reduce((sum,a)=>sum+a.potentialRevenueCents,0), requiresApproval: true as const };
}
