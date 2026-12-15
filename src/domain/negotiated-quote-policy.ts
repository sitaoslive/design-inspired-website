// Deterministic quote policy. A permitted draft is not authorization to send or charge.
export interface QuotePolicy {
  businessId: string;
  currency: string;
  cataloguePriceMinor: number;
  verifiedCostMinor: number | null;
  minimumMarginBps: number;
  maximumDiscountBps: number;
  version: string;
}

export function assessNegotiatedQuote(input: {
  policy: QuotePolicy;
  businessId: string;
  currency: string;
  policyVersion: string;
  proposedPriceMinor: number;
  availableUnits: number;
  requestedUnits: number;
}) {
  const { policy: p } = input;
  const integer = (n: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
    Number.isSafeInteger(n) && n >= min && n <= max;
  const deny = (reason: string) => ({ eligible: false as const, reason });
  if (
    !p.businessId ||
    !p.version ||
    p.businessId !== input.businessId ||
    p.version !== input.policyVersion ||
    !/^[A-Z]{3}$/.test(p.currency) ||
    p.currency !== input.currency
  ) return deny("scope_or_version_mismatch");
  if (
    !integer(p.cataloguePriceMinor, 1) ||
    p.verifiedCostMinor === null ||
    !integer(p.verifiedCostMinor, 0) ||
    !integer(p.minimumMarginBps, 0, 9999) ||
    !integer(p.maximumDiscountBps, 0, 10000) ||
    !integer(input.proposedPriceMinor, 1) ||
    !integer(input.requestedUnits, 1) ||
    !integer(input.availableUnits, 0)
  ) return deny("invalid_or_unverified_economics");
  if (input.requestedUnits > input.availableUnits) return deny("insufficient_capacity");
  const price = BigInt(input.proposedPriceMinor);
  const list = BigInt(p.cataloguePriceMinor);
  const cost = BigInt(p.verifiedCostMinor);
  const scale = BigInt(10000);
  if (price > list) return deny("above_catalogue");
  if (price * scale < list * BigInt(10000 - p.maximumDiscountBps))
    return deny("discount_limit");
  if ((price - cost) * scale < price * BigInt(p.minimumMarginBps))
    return deny("margin_floor");
  const total = price * BigInt(input.requestedUnits);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return deny("total_overflow");
  return {
    eligible: true as const,
    totalMinor: Number(total),
    requiresReservation: true as const,
    requiresExecutionAuthorization: true as const,
  };
}
