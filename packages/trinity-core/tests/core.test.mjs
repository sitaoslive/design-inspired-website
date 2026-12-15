import test from "node:test";
import assert from "node:assert/strict";
import {
  assessNegotiatedQuote,
  checkoutMarginPolicy,
  verifyCheckoutEconomics,
  checkBusinessAssignments,
  checkIndependentReleases,
} from "../src/index.ts";

test("checkout rejects unknown costs and exact margin violations", () => {
  assert.equal(checkoutMarginPolicy(undefined), 6500);
  assert.throws(() => checkoutMarginPolicy("10000"));
  assert.deepEqual(
    verifyCheckoutEconomics({ priceCents: 10000, costCents: 3500, minimumMarginBps: 6500 }),
    { priceCents: 10000, costCents: 3500 },
  );
  for (const costCents of [3501, null, NaN, -1, "3000"]) {
    assert.throws(() => verifyCheckoutEconomics({ priceCents: 10000, costCents, minimumMarginBps: 6500 }));
  }
});

test("negotiation is limited to verified business economics and available stock", () => {
  const input = {
    policy: {
      businessId: "fixture", currency: "USD", cataloguePriceMinor: 10000,
      verifiedCostMinor: 3000, minimumMarginBps: 6500, maximumDiscountBps: 2000, version: "v1",
    },
    businessId: "fixture", currency: "USD", policyVersion: "v1",
    proposedPriceMinor: 9000, availableUnits: 2, requestedUnits: 2,
  };
  assert.deepEqual(assessNegotiatedQuote(input), {
    eligible: true, totalMinor: 18000, requiresReservation: true, requiresExecutionAuthorization: true,
  });
  assert.equal(assessNegotiatedQuote({ ...input, businessId: "other" }).eligible, false);
  assert.equal(assessNegotiatedQuote({ ...input, proposedPriceMinor: 8571 }).eligible, false);
  assert.equal(assessNegotiatedQuote({ ...input, proposedPriceMinor: 8572 }).eligible, true);
  assert.equal(assessNegotiatedQuote({ ...input, availableUnits: 1 }).eligible, false);
});

test("independent business infrastructure never reuses private HQ resources", () => {
  const hq = {
    businessId: "hq", role: "hq", environment: "production",
    supabaseProjectRef: "1".repeat(20), n8nOrigin: "https://n8n.example.invalid",
    n8nAccountRef: "hq", deploymentOrigin: "https://hq.example.invalid", secretNamespace: "hq",
  };
  const art = {
    ...hq, businessId: "art", role: "art", supabaseProjectRef: "2".repeat(20),
    n8nAccountRef: "art", deploymentOrigin: "https://art.example.invalid", secretNamespace: "art",
  };
  assert.equal(checkBusinessAssignments([hq, art]).eligibleForConnectionCheck, true);
  assert.equal(checkBusinessAssignments([hq, { ...hq, businessId: "art", role: "art" }]).blockers.length, 4);
  assert.equal(checkBusinessAssignments([art]).eligibleForConnectionCheck, false);
  assert.equal(checkBusinessAssignments([hq, art]).liveVerified, false);
});

test("public and incomplete repositories never satisfy release review", () => {
  const result = checkIndependentReleases([]);
  assert.equal(result.eligibleForReview, false);
  assert.equal(result.liveVerified, false);
  assert.equal(result.blockers.length, 4);
});
