import type { SupabaseClient } from "@supabase/supabase-js";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { checkRateLimitEdge } from "./rate-limit.server";
import { createStripeCheckoutSession } from "@/services/stripe.server";
import { QUICK_PRODUCTS, customerBriefSchema, type CustomerBrief } from "@/domain/quick-commerce";
import { buildQuickProductForUser } from "./quick-commerce.server";

const supported = ["social_starter", "website_express"] as const;
function config() {
  return {
    enabled: process.env["TRINITY_QUICK_ORDERS_ENABLED"] === "true",
    workspace: process.env["TRINITY_SOCIAL_BILLING_WORKSPACE_ID"] ?? "",
    owner: process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ?? "",
    origin: process.env["TRINITY_PUBLIC_ORIGIN"] ?? "",
    live: process.env["TRINITY_QUICK_ORDERS_LIVE_MODE"] === "true",
  };
}
export async function activeProducts(db: SupabaseClient) {
  const { data, error } = await db
    .from("offers")
    .select("code,price_usd_cents,stripe_price_id,billing")
    .eq("active", true)
    .in("code", [...supported]);
  if (error) throw new Error("Product catalogue unavailable");
  return QUICK_PRODUCTS.flatMap((p) => {
    const row = data?.find(
      (o) =>
        o.code === p.code &&
        o.billing === "one_time" &&
        typeof o.stripe_price_id === "string" &&
        o.stripe_price_id,
    );
    if (!row || Number(row.price_usd_cents) < Math.ceil(p.costCeilingCents / 0.3)) return [];
    return [
      {
        code: p.code,
        name: p.name,
        scope: p.scope,
        priceCents: Number(row.price_usd_cents),
        stripePriceId: String(row.stripe_price_id),
        costCeilingCents: p.costCeilingCents,
      },
    ];
  });
}

export async function listQuickOrders() {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient(),
    cfg = config();
  if (!cfg.enabled || !cfg.workspace) return { enabled: false, products: [], orders: [] };
  const [products, result] = await Promise.all([
    activeProducts(db),
    db
      .from("quick_product_orders")
      .select("id,offer_code,status,price_cents,created_at,checkout_url,error")
      .eq("user_id", userId)
      .eq("workspace_id", cfg.workspace)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  if (result.error) throw new Error("Order history unavailable");
  return {
    enabled: true,
    products: products.map(({ code, name, scope, priceCents }) => ({
      code,
      name,
      scope,
      priceCents,
    })),
    orders: (result.data ?? []).map((o) => ({
      id: String(o.id),
      offer: String(o.offer_code),
      status: String(o.status),
      priceCents: Number(o.price_cents),
      createdAt: String(o.created_at),
      checkoutUrl: o.status === "awaiting_payment" ? String(o.checkout_url ?? "") : null,
      needsReview: o.status === "review_required",
    })),
  };
}

export async function startQuickCheckout(input: {
  requestId: string;
  offerCode: string;
  expectedPriceCents: number;
  brief: CustomerBrief;
  campaignId?: string | undefined;
  confirmed: true;
}) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient(),
    cfg = config();
  if (!cfg.enabled || !cfg.workspace || !cfg.owner || !cfg.origin)
    throw new Error("Quick products not enabled");
  const key = process.env["STRIPE_SECRET_KEY"] ?? "";
  if (!key.startsWith(cfg.live ? "sk_live_" : "sk_test_"))
    throw new Error("Stripe key and quick order mode do not match");
  if (!(await checkRateLimitEdge(db, "quick-order:" + userId, 3)).allowed)
    throw new Error("Please retry later");
  const brief = customerBriefSchema.parse(input.brief);
  const product = (await activeProducts(db)).find((p) => p.code === input.offerCode);
  if (!product || product.priceCents !== input.expectedPriceCents)
    throw new Error("Offer or price changed; review again");
  const origin = new URL(cfg.origin);
  if (origin.protocol !== "https:" || origin.username || origin.password)
    throw new Error("Checkout origin not configured");
  let campaignId: string | null = null;
  if (input.campaignId) {
    const campaign = await db
      .from("studio_jobs")
      .select("id")
      .eq("id", input.campaignId)
      .eq("user_id", cfg.owner)
      .eq("studio", "Instagram Publisher")
      .eq("status", "succeeded")
      .maybeSingle();
    if (campaign.error) throw new Error("Campaign verification unavailable");
    const published = campaign.data
      ? null
      : await db
          .from("trinity_social_posts")
          .select("id")
          .eq("id", input.campaignId)
          .eq("workspace_id", cfg.workspace)
          .eq("owner_id", cfg.owner)
          .eq("status", "posted")
          .eq("privacy", "public")
          .maybeSingle();
    if (published?.error) throw new Error("Campaign verification unavailable");
    campaignId = campaign.data || published?.data ? input.campaignId : null;
  }
  const saved = await db.from("quick_product_orders").insert({
    id: input.requestId,
    workspace_id: cfg.workspace,
    user_id: userId,
    offer_code: product.code,
    kind: product.code === "website_express" ? "website" : "marketing",
    brief,
    price_cents: product.priceCents,
    live_mode: cfg.live,
    stripe_price_id: product.stripePriceId,
    campaign_id: campaignId,
  });
  if (saved.error?.code === "23505") {
    const previous = await db
      .from("quick_product_orders")
      .select("checkout_url,status,offer_code,price_cents")
      .eq("id", input.requestId)
      .eq("user_id", userId)
      .eq("workspace_id", cfg.workspace)
      .maybeSingle();
    if (
      previous.error ||
      previous.data?.offer_code !== product.code ||
      previous.data?.price_cents !== product.priceCents ||
      previous.data?.status !== "awaiting_payment" ||
      !previous.data.checkout_url
    )
      throw new Error("Existing order requires reconciliation; do not create a duplicate");
    return { url: String(previous.data.checkout_url), orderId: input.requestId };
  }
  if (saved.error) throw new Error("Order creation unavailable");
  try {
    const session = await createStripeCheckoutSession({
      quickOrder: true,
      dealId: input.requestId,
      workspaceId: cfg.workspace,
      offerCode: product.code,
      stripePriceId: product.stripePriceId,
      expectedPriceCents: product.priceCents,
      billing: "one_time",
      successUrl: origin.origin + "/account",
      cancelUrl: origin.origin + "/account",
    });
    const url = new URL(session.url);
    if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com")
      throw new Error("Unexpected checkout URL");
    const linked = await db
      .from("quick_product_orders")
      .update({
        stripe_session_id: session.sessionId,
        checkout_url: url.href,
        status: "awaiting_payment",
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.requestId)
      .eq("user_id", userId)
      .eq("status", "checkout_pending")
      .select("id")
      .maybeSingle();
    if (linked.error || !linked.data) throw new Error("Checkout not linked");
    return { url: url.href, orderId: input.requestId };
  } catch (cause) {
    await db
      .from("quick_product_orders")
      .update({ error: "Checkout outcome requires reconciliation" })
      .eq("id", input.requestId)
      .eq("user_id", userId)
      .eq("status", "checkout_pending");
    throw new Error("Checkout not confirmed; review existing order before retrying", { cause });
  }
}

export async function downloadQuickProduct(orderId: string) {
  const userId = await requireCustomerUserId(),
    db = getConsoleAdminClient();
  const { data, error } = await db
    .from("quick_product_orders")
    .select("output_text,output_mime")
    .eq("id", orderId)
    .eq("user_id", userId)
    .eq("status", "delivered")
    .eq("refund_cents", 0)
    .maybeSingle();
  if (error || !data?.output_text || !["text/html", "application/json"].includes(data.output_mime))
    throw new Error("Paid deliverable not available");
  return { output: String(data.output_text), mime: String(data.output_mime) };
}

export async function runQuickOrderTick(db: SupabaseClient) {
  const cfg = config();
  if (!cfg.enabled || !cfg.workspace || !cfg.owner) return false;
  const member = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", cfg.workspace)
    .eq("user_id", cfg.owner)
    .maybeSingle();
  if (member.error || member.data?.role !== "owner")
    throw new Error("Product factory owner unavailable");
  const stale = await db
    .from("quick_product_orders")
    .update({
      status: "review_required",
      error: "Production outcome uncertain; reconcile before restarting",
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", cfg.workspace)
    .eq("status", "producing")
    .lt("updated_at", new Date(Date.now() - 5 * 60_000).toISOString());
  if (stale.error) throw new Error("Order recovery unavailable");
  const { data: row, error } = await db
    .from("quick_product_orders")
    .select("id,user_id,kind,brief,offer_code,price_cents")
    .eq("workspace_id", cfg.workspace)
    .eq("status", "paid")
    .eq("refund_cents", 0)
    .order("paid_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Paid product queue unavailable");
  if (!row) return false;
  const claim = await db
    .from("quick_product_orders")
    .update({ status: "producing", updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("workspace_id", cfg.workspace)
    .eq("status", "paid")
    .eq("refund_cents", 0)
    .select("id")
    .maybeSingle();
  if (claim.error || !claim.data) return false;
  try {
    const product = QUICK_PRODUCTS.find((p) => p.code === row.offer_code);
    if (!product || (row.kind !== "website" && row.kind !== "marketing"))
      throw new Error("Product configuration unavailable");
    const brief = customerBriefSchema.parse(row.brief);
    const output = await buildQuickProductForUser(
      { kind: row.kind, brief },
      { db, workspaceId: cfg.workspace, userId: String(row.user_id) },
      product.costCeilingCents,
    );
    const done = await db
      .from("quick_product_orders")
      .update({
        status: "delivered",
        output_text: output.output,
        output_mime: output.mime,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("workspace_id", cfg.workspace)
      .eq("status", "producing")
      .eq("refund_cents", 0)
      .select("id")
      .maybeSingle();
    if (done.error || !done.data)
      throw new Error("Delivery not committed; payment or state changed");
  } catch {
    await db
      .from("quick_product_orders")
      .update({
        status: "review_required",
        error: "Product generation needs review; never repeat an ambiguous paid call",
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("workspace_id", cfg.workspace)
      .eq("status", "producing");
  }
  return true;
}
