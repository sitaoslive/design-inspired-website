// Pure financial check for the existing owner-approved checkout path.
// Recorded cost is an estimate, not a guarantee of realized margin.
export function checkoutMarginPolicy(raw: string | undefined): number {
  if (raw === undefined) return 6500;
  if (!/^\d{1,4}$/.test(raw)) throw new Error("Invalid checkout margin configuration");
  const value = Number(raw);
  if (value > 9999) throw new Error("Invalid checkout margin configuration");
  return value;
}

export function verifyCheckoutEconomics(input: {
  priceCents: unknown;
  costCents: unknown;
  minimumMarginBps: number;
}) {
  const { priceCents: price, costCents: cost, minimumMarginBps: margin } = input;
  if (
    typeof price !== "number" ||
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    typeof cost !== "number" ||
    !Number.isSafeInteger(cost) ||
    cost < 0 ||
    !Number.isSafeInteger(margin) ||
    margin < 0 ||
    margin > 9999
  ) {
    throw new Error("Checkout requires recorded valid delivery economics");
  }
  if ((BigInt(price) - BigInt(cost)) * BigInt(10000) < BigInt(price) * BigInt(margin)) {
    throw new Error("Offer is below the configured minimum estimated margin");
  }
  return { priceCents: price, costCents: cost };
}
