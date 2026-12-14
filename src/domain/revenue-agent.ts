// Autonomous Revenue Agent — deterministic $40,000/mo gap & recovery engine (zero I/O).

import { MONTHLY_REVENUE_TARGET_CENTS } from "./pricing";
import { UNIVERSAL_SERVICE_CATALOGUE } from "./service-catalogue";

export interface RevenueOffer {
  code: string;
  name: string;
  priceUsdCents: number;
  estimatedInternalCostCents: number | null;
}
export function revenueOfferMargin(offer: RevenueOffer): number | null {
  const price = offer.priceUsdCents;
  const cost = offer.estimatedInternalCostCents;
  if (
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    cost === null ||
    !Number.isSafeInteger(cost) ||
    cost < 0
  )
    return null;
  return Math.floor(((price - cost) * 100) / price);
}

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
    marginPct: number | null;
  }>;
  recoveryActions: string[];
}

export function analyzeRevenueGap(input: {
  collectedMonthCents: number;
  activeMrrCents: number;
  repliesWaiting: number;
  wowUpgradeEligibleCount: number;
  targetCents?: number;
  catalogue?: readonly RevenueOffer[];
}): RevenueGapSnapshot {
  const targetCents = input.targetCents ?? MONTHLY_REVENUE_TARGET_CENTS;
  if (!Number.isSafeInteger(targetCents) || targetCents <= 0)
    throw new Error("Invalid revenue target");
  if (!Number.isSafeInteger(input.collectedMonthCents))
    throw new Error("Invalid collected revenue");
  const collectedCents = input.collectedMonthCents;
  const gapCents = Math.max(0, targetCents - collectedCents);
  const attainmentPct =
    targetCents > 0
      ? Math.max(0, Math.min(100, Math.round((collectedCents / targetCents) * 100)))
      : 0;

  const recommendedMix = (input.catalogue ?? UNIVERSAL_SERVICE_CATALOGUE)
    .filter((s) => Number.isSafeInteger(s.priceUsdCents) && s.priceUsdCents > 0)
    .map((svc) => ({
      code: svc.code,
      name: svc.name,
      unitsNeeded: gapCents === 0 ? 0 : Math.ceil(gapCents / svc.priceUsdCents),
      marginPct: revenueOfferMargin(svc),
    }));

  const recoveryActions: string[] = [];
  if (input.repliesWaiting > 0) {
    recoveryActions.push(
      `Respond to ${input.repliesWaiting} waiting prospect ${input.repliesWaiting === 1 ? "reply" : "replies"} under 1h SLA in Pipeline.`,
    );
  }
  if (input.wowUpgradeEligibleCount > 0) {
    recoveryActions.push(
      `Review the current approved upgrade terms and offer a relevant upgrade to ${input.wowUpgradeEligibleCount} eligible WOW Reel client(s).`,
    );
  }
  if (gapCents > 0) {
    recoveryActions.push(
      `Review catalogue offers against available delivery capacity and verified conversion rates to address the ${(gapCents / 100).toFixed(0)} gap. Do not treat estimated margins as realized profit.`,
    );
  } else {
    recoveryActions.push(
      "Monthly revenue target achieved — prioritize retention and high-margin services.",
    );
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
  catalogue?: readonly RevenueOffer[];
}) {
  if (!Number.isSafeInteger(input.gapCents) || input.gapCents < 0)
    throw new Error("Invalid revenue gap");
  const minimumMargin = input.minimumMarginPct ?? 65;
  if (!Number.isFinite(minimumMargin) || minimumMargin < 0 || minimumMargin > 100)
    throw new Error("Invalid minimum margin");
  let remaining = input.gapCents;
  const allocations: Array<{
    code: string;
    units: number;
    potentialRevenueCents: number;
    estimatedCostCents: number;
  }> = [];
  const offers = [...(input.catalogue ?? UNIVERSAL_SERVICE_CATALOGUE)]
    .filter(
      (s): s is RevenueOffer & { estimatedInternalCostCents: number } =>
        s.priceUsdCents > 0 &&
        s.estimatedInternalCostCents !== null &&
        (revenueOfferMargin(s) ?? -Infinity) >= minimumMargin,
    )
    .toSorted(
      (a, b) =>
        (revenueOfferMargin(b) ?? 0) - (revenueOfferMargin(a) ?? 0) ||
        b.priceUsdCents - a.priceUsdCents,
    );
  for (const offer of offers) {
    const capacity = input.availableUnits[offer.code] ?? 0;
    if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > 10000)
      throw new Error("Invalid delivery capacity");
    const units = Math.min(capacity, Math.ceil(remaining / offer.priceUsdCents));
    if (!units) continue;
    const potentialRevenueCents = units * offer.priceUsdCents;
    allocations.push({
      code: offer.code,
      units,
      potentialRevenueCents,
      estimatedCostCents: units * offer.estimatedInternalCostCents,
    });
    remaining = Math.max(0, remaining - potentialRevenueCents);
  }
  return {
    allocations,
    uncoveredGapCents: remaining,
    potentialRevenueCents: allocations.reduce((sum, a) => sum + a.potentialRevenueCents, 0),
    requiresApproval: true as const,
  };
}
