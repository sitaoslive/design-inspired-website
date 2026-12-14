import { requireBrandCustomer } from "./customer-brands.server";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
function appOrigin() {
  const configured = process.env["TRINITY_PUBLIC_ORIGIN"] ?? getRequest()?.url;
  if (!configured)
    throw new Error("Configure TRINITY_PUBLIC_ORIGIN before enabling customer billing");
  const origin = new URL(configured);
  if (
    (origin.protocol !== "https:" && origin.hostname !== "localhost") ||
    origin.username ||
    origin.password
  )
    throw new Error("Configure a trusted HTTPS application origin");
  return origin.origin;
}
async function stripe(path: string, params?: URLSearchParams, key?: string) {
  const secret = process.env["STRIPE_SECRET_KEY"];
  if (!secret) throw new Error("Billing not configured");
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + secret,
      "Stripe-Version": "2024-06-20",
      ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(params ? { body: params.toString() } : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Stripe request not confirmed");
  return await response.json();
}
const checkoutResult = z.object({
  id: z.string().startsWith("cs_"),
  url: z
    .string()
    .url()
    .refine(
      (v) => new URL(v).hostname === "checkout.stripe.com" && new URL(v).protocol === "https:",
    ),
});
export async function getCustomerBilling() {
  const { db, userId } = await requireBrandCustomer();
  const [plans, contract, access, balance] = await Promise.all([
    db
      .from("plans")
      .select("slug,name,monthly_price_cents,monthly_credits,catalogue_revision,checkout_enabled")
      .order("sort_order"),
    db
      .from("customer_billing_contracts")
      .select(
        "id,plan_slug,status,paid_through,price_cents,monthly_credits,stripe_customer_id,created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.rpc("effective_customer_plan", { p_user: userId }),
    db.rpc("customer_credit_balance", { p_user: userId }),
  ]);
  if (plans.error || contract.error || access.error || balance.error)
    throw new Error("Billing information unavailable. Check migration 0039.");
  const c = contract.data;
  const { data: invoices, error: invoiceError } = c
    ? await db
        .from("customer_billing_invoices")
        .select(
          "invoice_id,amount_cents,credits,credits_reversed,paid_at,refunded_cents,period_end",
        )
        .eq("contract_id", c.id)
        .order("paid_at", { ascending: false })
        .limit(12)
    : { data: [], error: null };
  if (invoiceError) throw new Error("Invoice history unavailable");
  return {
    enabled:
      process.env["TRINITY_ENABLE_CUSTOMER_CHECKOUT"] === "true" &&
      !!process.env["STRIPE_SECRET_KEY"],
    plans: (plans.data ?? []).map((p) => ({
      slug: String(p.slug),
      name: String(p.name),
      priceCents: p.monthly_price_cents == null ? null : Number(p.monthly_price_cents),
      credits: Number(p.monthly_credits),
      revision: Number(p.catalogue_revision),
      enabled: p.checkout_enabled === true,
    })),
    contract: c
      ? {
          planSlug: String(c.plan_slug),
          status: String(c.status),
          paidThrough: c.paid_through ? String(c.paid_through) : null,
          priceCents: Number(c.price_cents),
          credits: Number(c.monthly_credits),
          canManage: !!c.stripe_customer_id,
        }
      : null,
    accessPlan: String(access.data),
    balance: Number(balance.data),
    invoices: (invoices ?? []).map((i) => ({
      id: String(i.invoice_id),
      amountCents: Number(i.amount_cents),
      credits: Number(i.credits),
      creditsReversed: Number(i.credits_reversed),
      paidAt: String(i.paid_at),
      refundedCents: Number(i.refunded_cents),
      periodEnd: String(i.period_end),
    })),
  };
}
export async function startCustomerCheckout(input: { planSlug: string; revision: number }) {
  const { db, userId } = await requireBrandCustomer();
  if (process.env["TRINITY_ENABLE_CUSTOMER_CHECKOUT"] !== "true")
    throw new Error("Customer checkout is not enabled");
  const { data: c, error } = await db.rpc("prepare_customer_checkout", {
    p_user: userId,
    p_plan: input.planSlug,
    p_revision: input.revision,
  });
  if (error || !c)
    throw new Error("Plan unavailable or existing checkout/subscription needs resolution.");
  if (c.session_id && c.checkout_url) {
    const session = z
      .object({ id: z.string(), status: z.string() })
      .parse(await stripe("checkout/sessions/" + encodeURIComponent(String(c.session_id))));
    if (session.id !== c.session_id || session.status !== "open")
      throw new Error(
        "Checkout is no longer open. Use Reconcile checkout before starting another.",
      );
    return { url: checkoutResult.parse({ id: c.session_id, url: c.checkout_url }).url };
  }
  const price = z
    .object({
      active: z.literal(true),
      currency: z.literal("usd"),
      unit_amount: z.number().int(),
      type: z.literal("recurring"),
      recurring: z.object({ interval: z.literal("month"), interval_count: z.literal(1) }),
    })
    .parse(await stripe("prices/" + encodeURIComponent(String(c.price_id))));
  if (price.unit_amount !== c.price_cents)
    throw new Error("Configured Stripe price does not match the plan. Contact support.");
  const origin = appOrigin(),
    params = new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": String(c.price_id),
      "line_items[0][quantity]": "1",
      success_url: origin + "/account",
      cancel_url: origin + "/account",
      "metadata[trinity_customer_contract]": String(c.id),
      "subscription_data[metadata][trinity_customer_contract]": String(c.id),
      client_reference_id: userId,
    });
  const session = checkoutResult.parse(
    await stripe("checkout/sessions", params, "trinity-customer-" + String(c.id)),
  );
  const { data: saved, error: saveError } = await db
    .from("customer_billing_contracts")
    .update({ session_id: session.id, checkout_url: session.url })
    .eq("id", c.id)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (saveError || !saved)
    throw new Error(
      "Checkout link not confirmed. Retry the same plan; do not create another payment.",
    );
  return { url: session.url };
}
export async function openCustomerBillingPortal() {
  const { db, userId } = await requireBrandCustomer();
  const { data, error } = await db
    .from("customer_billing_contracts")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .not("stripe_customer_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data?.stripe_customer_id) throw new Error("No billing customer found");
  const result = z
    .object({
      url: z
        .string()
        .url()
        .refine(
          (v) => new URL(v).hostname === "billing.stripe.com" && new URL(v).protocol === "https:",
        ),
    })
    .parse(
      await stripe(
        "billing_portal/sessions",
        new URLSearchParams({
          customer: String(data.stripe_customer_id),
          return_url: appOrigin() + "/account",
        }),
      ),
    );
  return result;
}

/** Read-only provider lookup, then the same transactional event handler used by
 * signed webhooks. No new payment, no new subscription, no fake invoice. */
export async function reconcileCustomerCheckout() {
  const { db, userId } = await requireBrandCustomer();
  const { data: c, error } = await db
    .from("customer_billing_contracts")
    .select("id,session_id,first_invoice_id,status")
    .eq("user_id", userId)
    .in("status", ["pending", "awaiting_invoice"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !c?.session_id)
    throw new Error(
      "No saved checkout to reconcile. Contact support if a request was interrupted before its link was saved.",
    );
  const session = z
    .object({
      id: z.string(),
      status: z.string(),
      payment_status: z.string(),
      invoice: z.string().nullable().optional(),
    })
    .passthrough()
    .parse(await stripe("checkout/sessions/" + encodeURIComponent(String(c.session_id))));
  if (session.id !== c.session_id) throw new Error("Checkout identity mismatch");
  if (session.status === "open")
    return { status: "Checkout is still open. Resume it or allow it to expire." };
  if (session.status !== "complete" && session.status !== "expired")
    throw new Error("Unknown checkout status");
  if (session.status === "complete" && session.payment_status !== "paid")
    return { status: "Payment is not yet confirmed." };
  const { data: result, error: applyError } = await db.rpc("apply_trinity_stripe_event", {
    p_event: "reconcile-customer:" + session.id + ":" + session.status,
    p_kind:
      session.status === "expired" ? "checkout.session.expired" : "checkout.session.completed",
    p_created: new Date().toISOString(),
    p_object: session,
  });
  if (applyError || !result)
    throw new Error("Checkout reconciliation not confirmed. Contact support.");
  if (session.status === "expired") return { status: "Expired checkout released." };
  if (!session.invoice) throw new Error("Checkout paid but invoice reference unavailable.");
  const invoice = z
    .object({ id: z.string(), status: z.string(), created: z.number().int().positive() })
    .passthrough()
    .parse(await stripe("invoices/" + encodeURIComponent(session.invoice)));
  if (invoice.id !== session.invoice) throw new Error("Invoice identity mismatch");
  if (invoice.status !== "paid") return { status: "Awaiting paid invoice." };
  const { error: invoiceError, data: recorded } = await db.rpc("apply_trinity_stripe_event", {
    p_event: "reconcile-customer-invoice:" + invoice.id,
    p_kind: "invoice.paid",
    p_created: new Date(invoice.created * 1000).toISOString(),
    p_object: invoice,
  });
  if (invoiceError || !recorded)
    throw new Error(
      "Invoice reconciliation requires review. No duplicate credit grant was attempted.",
    );
  return { status: "Paid invoice reconciled. Refresh studio access." };
}
