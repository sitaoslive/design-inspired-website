// Pure pricing, upgrade-credit, and effective hourly rate calculations.

export const WOW_REEL_UPGRADE_CREDIT_CENTS = 49_700;
export const WOW_REEL_UPGRADE_WINDOW_DAYS = 14;
export const MONTHLY_REVENUE_TARGET_CENTS = 4_000_000; // $40,000 USD

export interface OfferPriceInput {
  offerCode: string;
  priceUsdCents: number;
  wowReelPurchasedAt?: Date | null;
  now?: Date;
}

export function calculateUpgradeCreditCents(input: OfferPriceInput): number {
  if (input.offerCode !== "campaign_pack" || !input.wowReelPurchasedAt) {
    return 0;
  }
  const now = input.now ?? new Date();
  const windowMs = WOW_REEL_UPGRADE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const elapsed = now.getTime() - input.wowReelPurchasedAt.getTime();
  if (elapsed < 0 || elapsed > windowMs) {
    return 0;
  }
  if (WOW_REEL_UPGRADE_CREDIT_CENTS >= input.priceUsdCents) {
    return 0;
  }
  return WOW_REEL_UPGRADE_CREDIT_CENTS;
}

export function calculateNetDealCents(priceUsdCents: number, creditUsdCents: number): number {
  if (priceUsdCents <= 0) {
    throw new Error("price_must_be_positive");
  }
  if (creditUsdCents < 0 || creditUsdCents >= priceUsdCents) {
    throw new Error("invalid_credit_amount");
  }
  return priceUsdCents - creditUsdCents;
}

export function calculateEffectiveHourlyRateCents(
  revenueUsdCents: number,
  loggedSeconds: number,
): number | null {
  if (loggedSeconds <= 0) return null;
  const hours = loggedSeconds / 3600;
  return Math.round(revenueUsdCents / hours);
}

export function formatUsdFromCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = (abs / 100).toLocaleString("en-US", {
    minimumFractionDigits: abs % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${negative ? "-" : ""}$${dollars}`;
}
