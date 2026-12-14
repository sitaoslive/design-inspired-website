import type { SupabaseClient } from "@supabase/supabase-js";
// Stripe REST adapter using Web Crypto & fetch (Cloudflare Workers + Node compatible).

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSec = 300,
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;

  let timestamp: string | undefined;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(",")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === "t") timestamp = v;
    if (k === "v1") signatures.push(v);
  }

  const tsNum = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(tsNum) ||
    signatures.length === 0 ||
    Math.abs(nowSec - tsNum) > toleranceSec
  ) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${tsNum}.${rawBody}`));
  const expected = toHex(new Uint8Array(mac));

  return signatures.some((sig) => timingSafeEqualStr(sig, expected));
}

export interface CreateCheckoutInput {
  stripePriceId: string;
  workspaceId: string;
  dealId: string;
  offerCode: string;
  customerEmail?: string | undefined;
  stripeCustomerId?: string | undefined;
  successUrl: string;
  cancelUrl: string;
  creditUsdCents?: number | undefined;
  billing: "one_time" | "monthly";
  expectedPriceCents: number;
}

export async function createStripeCheckoutSession(
  input: CreateCheckoutInput,
): Promise<{ sessionId: string; url: string }> {
  const secretKey = process.env["STRIPE_SECRET_KEY"];
  if (!secretKey) {
    throw new Error("Missing STRIPE_SECRET_KEY");
  }

  const priceResponse = await fetch(
    "https://api.stripe.com/v1/prices/" + encodeURIComponent(input.stripePriceId),
    { headers: { Authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(15000) },
  );
  if (!priceResponse.ok) throw new Error("Stripe price verification failed");
  const price = toRecord(await priceResponse.json());
  const recurring = price ? toRecord(price["recurring"]) : null;
  if (
    !price ||
    price["active"] !== true ||
    price["currency"] !== "usd" ||
    price["unit_amount"] !== input.expectedPriceCents ||
    (input.billing === "monthly"
      ? price["type"] !== "recurring" ||
        recurring?.["interval"] !== "month" ||
        recurring?.["interval_count"] !== 1
      : price["type"] !== "one_time")
  ) {
    throw new Error("Stripe price does not match the saved service amount and billing terms.");
  }
  const params = new URLSearchParams();
  params.set("mode", input.billing === "monthly" ? "subscription" : "payment");
  params.set("line_items[0][price]", input.stripePriceId);
  params.set("line_items[0][quantity]", "1");
  params.set("success_url", input.successUrl);
  params.set("cancel_url", input.cancelUrl);
  params.set("metadata[workspace_id]", input.workspaceId);
  params.set("metadata[deal_id]", input.dealId);
  params.set("metadata[offer_code]", input.offerCode);

  const metadataTarget = input.billing === "monthly" ? "subscription_data" : "payment_intent_data";
  for (const [key, val] of Object.entries({
    workspace_id: input.workspaceId,
    deal_id: input.dealId,
    offer_code: input.offerCode,
  }))
    params.set(metadataTarget + "[metadata][" + key + "]", val);
  if (input.stripeCustomerId) {
    params.set("customer", input.stripeCustomerId);
  } else if (input.customerEmail) {
    params.set("customer_email", input.customerEmail);
  }

  if (input.creditUsdCents && input.creditUsdCents > 0 && input.billing === "one_time") {
    const couponParams = new URLSearchParams();
    couponParams.set("amount_off", String(input.creditUsdCents));
    couponParams.set("currency", "usd");
    couponParams.set("duration", "once");
    couponParams.set("name", "WOW Reel Upgrade Credit");

    const couponRes = await fetch("https://api.stripe.com/v1/coupons", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": "trinity-coupon-" + input.dealId,
      },
      signal: AbortSignal.timeout(15000),
      body: couponParams.toString(),
    });
    if (!couponRes.ok) {
      throw new Error(`stripe_coupon_failed_${couponRes.status}`);
    }
    const couponJson: unknown = await couponRes.json();
    if (
      typeof couponJson === "object" &&
      couponJson !== null &&
      "id" in couponJson &&
      typeof couponJson.id === "string"
    ) {
      params.set("discounts[0][coupon]", couponJson.id);
    }
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": "trinity-checkout-" + input.dealId,
    },
    signal: AbortSignal.timeout(15000),
    body: params.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`stripe_checkout_failed_${res.status}: ${errText.slice(0, 200)}`);
  }

  const json: unknown = await res.json();
  if (
    typeof json !== "object" ||
    json === null ||
    !("id" in json) ||
    typeof json.id !== "string" ||
    !("url" in json) ||
    typeof json.url !== "string"
  ) {
    throw new Error("stripe_checkout_invalid_response");
  }

  return { sessionId: json.id, url: json.url };
}

export async function listRecentStripePayments(sinceUnixSec: number): Promise<
  Array<{
    id: string;
    amount: number;
    created: number;
    metadata: Record<string, string>;
    customerEmail: string | null;
  }>
> {
  const secretKey = process.env["STRIPE_SECRET_KEY"];
  if (!secretKey) return [];

  const url = `https://api.stripe.com/v1/payment_intents?created[gte]=${sinceUnixSec}&limit=100`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  if (!res.ok) return [];

  const json: unknown = await res.json();
  if (typeof json !== "object" || json === null || !("data" in json) || !Array.isArray(json.data)) {
    return [];
  }

  const results: Array<{
    id: string;
    amount: number;
    created: number;
    metadata: Record<string, string>;
    customerEmail: string | null;
  }> = [];

  for (const item of json.data) {
    if (typeof item !== "object" || item === null) continue;
    const status = "status" in item ? item.status : null;
    if (status !== "succeeded") continue;

    const id = "id" in item && typeof item.id === "string" ? item.id : null;
    const amount = "amount" in item && typeof item.amount === "number" ? item.amount : null;
    const created = "created" in item && typeof item.created === "number" ? item.created : null;
    const email =
      "receipt_email" in item && typeof item.receipt_email === "string" ? item.receipt_email : null;
    if (!id || amount === null || created === null) continue;

    const metadata: Record<string, string> = {};
    if ("metadata" in item && typeof item.metadata === "object" && item.metadata !== null) {
      for (const [k, v] of Object.entries(item.metadata)) {
        if (typeof v === "string") metadata[k] = v;
      }
    }
    results.push({ id, amount, created, metadata, customerEmail: email });
  }

  return results;
}

export async function retrieveStripeCheckout(sessionId: string): Promise<Record<string, unknown>> {
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) throw new Error("Stripe is not configured");
  if (!/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) throw new Error("Invalid checkout ID");
  const res = await fetch(
    "https://api.stripe.com/v1/checkout/sessions/" + encodeURIComponent(sessionId),
    { headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(15000) },
  );
  if (!res.ok) throw new Error("Could not retrieve stored checkout");
  const data = toRecord(await res.json());
  if (!data || data["id"] !== sessionId) throw new Error("Checkout identity mismatch");
  return data;
}

/** Reconcile only existing, saved checkout sessions for one workspace. Never creates a charge or refund. */
export async function reconcileWorkspaceStripeCheckouts(
  db: SupabaseClient,
  workspaceId: string,
): Promise<{ checked: number; inserted: number; needsReview: number }> {
  const { data, error } = await db
    .from("deals")
    .select("id,stripe_checkout_session_id")
    .eq("workspace_id", workspaceId)
    .in("stage", ["checkout_sent", "proposal_sent"])
    .not("stripe_checkout_session_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("Could not retrieve pending Stripe checkouts");
  let inserted = 0;
  let needsReview = 0;
  for (const deal of data ?? []) {
    try {
      const session = await retrieveStripeCheckout(String(deal.stripe_checkout_session_id));
      if (session["payment_status"] !== "paid") continue;
      if (typeof session["created"] !== "number" || typeof session["id"] !== "string") {
        needsReview++;
        continue;
      }
      const { data: result, error: applyError } = await db.rpc("apply_stripe_event", {
        p_event: "reconcile:" + session["id"],
        p_kind: "checkout.session.completed",
        p_created: new Date(session["created"] * 1000).toISOString(),
        p_object: session,
      });
      if (applyError || !result || result.status === "awaiting_invoice") needsReview++;
      else if (result.status === "fulfilled") inserted++;
    } catch {
      needsReview++;
    }
  }
  return { checked: data?.length ?? 0, inserted, needsReview };
}
