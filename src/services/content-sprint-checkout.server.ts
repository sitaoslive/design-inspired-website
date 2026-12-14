import { z } from "zod";
import { getConsoleAdminClient } from "./supabase-console.server";
import { requireCustomerUserId } from "@/lib/customer-auth.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { cleanAttribution } from "@/domain/inbound-attribution";
import { sprintBriefSchema, sprintResultSchema, type SprintBrief } from "@/domain/content-sprint";
import { getNeokensConfig } from "./neokens.server";

const orderSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  request_id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  email: z.string(),
  price_id: z.string().startsWith("price_"),
  price_cents: z.literal(2700),
  status: z.string(),
  stripe_session_id: z.string().nullable(),
  checkout_url: z.string().nullable(),
  created_at: z.string(),
});
function checkoutConfig() {
  const key = process.env["STRIPE_SECRET_KEY"] ?? "";
  const mode = process.env["TRINITY_SPRINT_STRIPE_MODE"];
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  const model = process.env["TRINITY_SPRINT_MODEL"];
  const maxCost = Number(process.env["TRINITY_SPRINT_MAX_COST_CENTS"]);
  if (
    process.env["TRINITY_ENABLE_CONTENT_SPRINT_CHECKOUT"] !== "true" ||
    process.env["TRINITY_SPRINT_WORKER_ENABLED"] !== "true" ||
    !owner ||
    !model ||
    !getNeokensConfig().configured ||
    !Number.isSafeInteger(maxCost) ||
    maxCost < 1 ||
    maxCost > 500 ||
    !["test", "live"].includes(mode ?? "") ||
    !(key.startsWith("sk_" + mode + "_") || key.startsWith("rk_" + mode + "_")) ||
    !process.env["STRIPE_WEBHOOK_SECRET"]
  )
    return null;
  const origin = process.env["TRINITY_PUBLIC_ORIGIN"];
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return { key, owner, model, maxCost, origin: url.origin, live: mode === "live" };
  } catch {
    return null;
  }
}

async function stripe(key: string, path: string, body?: URLSearchParams, idempotency?: string) {
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + key,
      "Stripe-Version": "2024-06-20",
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotency ? { "Idempotency-Key": idempotency } : {}),
    },
    ...(body ? { body: body.toString() } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Checkout could not be confirmed. Retry the same order.");
  const data: unknown = await response.json();
  return data;
}

export async function getSprintOrders() {
  const user = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { data, error } = await db
    .from("trinity_sprint_orders")
    .select("id,request_id,brief,attribution,status,result,refund_cents,created_at")
    .eq("user_id", user)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("Content Sprint orders unavailable");
  return {
    enabled: checkoutConfig() !== null,
    orders: (data ?? []).map((row) => ({
      id: String(row.id),
      requestId: String(row.request_id),
      brief: sprintBriefSchema.parse(row.brief),
      attribution: cleanAttribution(row.attribution ?? {}),
      status: String(row.status),
      result:
        row.status === "delivered" && row.refund_cents === 0
          ? sprintResultSchema.parse(row.result)
          : null,
      createdAt: String(row.created_at),
    })),
  };
}

export async function startSprintCheckout(input: {
  requestId: string;
  brief: SprintBrief;
  attribution?: Record<string, string> | undefined;
}) {
  const user = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const config = checkoutConfig();
  if (!config) throw new Error("Content Sprint is not open for purchases yet.");
  if (!(await checkRateLimitEdge(db, "sprint-checkout:" + user, 3)).allowed)
    throw new Error("Checkout limit reached. Try again shortly.");
  // Verify a viable approved production route before accepting an order.
  const { data: binding, error: bindingError } = await db
    .from("trinity_hq_binding")
    .select("workspace_id")
    .eq("owner_user_id", config.owner)
    .maybeSingle();
  if (bindingError || !binding) throw new Error("Content Sprint is not ready.");
  const heartbeat = await db
    .from("trinity_sprint_worker_health")
    .select("last_tick_at")
    .eq("workspace_id", binding.workspace_id)
    .maybeSingle();
  if (
    heartbeat.error ||
    !heartbeat.data ||
    Date.now() - Date.parse(String(heartbeat.data.last_tick_at)) > 15 * 60000
  )
    throw new Error("Content Sprint delivery worker is not confirmed online.");
  const { data: model, error: modelError } = await db
    .from("ai_model_registry")
    .select("input_price_per_1m_cents,output_price_per_1m_cents")
    .eq("workspace_id", binding.workspace_id)
    .eq("provider", "neokens")
    .eq("model_id", config.model)
    .eq("enabled", true)
    .eq("available", true)
    .not("designation", "in", "(none,restricted)")
    .not("last_pricing_verified_at", "is", null)
    .maybeSingle();
  if (
    modelError ||
    !model ||
    model.input_price_per_1m_cents == null ||
    model.output_price_per_1m_cents == null
  )
    throw new Error("Content Sprint production route is not configured.");
  const maxEstimated = Math.max(
    1,
    Math.ceil(
      (12000 * Number(model.input_price_per_1m_cents) +
        4096 * Number(model.output_price_per_1m_cents)) /
        1000000,
    ),
  );
  if (maxEstimated > config.maxCost)
    throw new Error("Content Sprint production cost needs review.");
  const { data, error } = await db.rpc("prepare_trinity_sprint", {
    p_owner: config.owner,
    p_user: user,
    p_request: input.requestId,
    p_brief: input.brief,
    p_attribution: cleanAttribution(input.attribution ?? {}),
    p_live: config.live,
  });
  if (error || !data)
    throw new Error("Product is unavailable or an existing checkout must be resumed.");
  const order = orderSchema.parse(data);
  if (order.status !== "pending") throw new Error("Order is no longer awaiting payment.");
  if (Date.now() - Date.parse(order.created_at) >= 23 * 3600000)
    throw new Error("This checkout requires support reconciliation before a new payment.");
  const sessionSchema = z.object({
    id: z.string().startsWith("cs_"),
    status: z.literal("open"),
    livemode: z.boolean(),
    url: z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "checkout.stripe.com";
      }),
  });
  if (order.stripe_session_id) {
    const session = sessionSchema.parse(
      await stripe(config.key, "checkout/sessions/" + encodeURIComponent(order.stripe_session_id)),
    );
    if (session.id !== order.stripe_session_id || session.livemode !== config.live)
      throw new Error("Stored checkout mismatch");
    return { url: session.url };
  }
  const price = z
    .object({
      active: z.literal(true),
      currency: z.literal("usd"),
      unit_amount: z.literal(2700),
      type: z.literal("one_time"),
      livemode: z.boolean(),
    })
    .parse(await stripe(config.key, "prices/" + encodeURIComponent(order.price_id)));
  if (price.livemode !== config.live) throw new Error("Product price environment mismatch");
  const body = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": order.price_id,
    "line_items[0][quantity]": "1",
    client_reference_id: user,
    customer_email: order.email,
    "metadata[trinity_sprint_order]": order.id,
    "payment_intent_data[metadata][trinity_sprint_order]": order.id,
    success_url: config.origin + "/account",
    cancel_url: config.origin + "/account",
  });
  const session = sessionSchema.parse(
    await stripe(config.key, "checkout/sessions", body, "trinity-sprint-" + order.id),
  );
  if (session.livemode !== config.live) throw new Error("Checkout environment mismatch");
  const saved = await db
    .from("trinity_sprint_orders")
    .update({ stripe_session_id: session.id, checkout_url: session.url })
    .eq("id", order.id)
    .eq("user_id", user)
    .eq("status", "pending")
    .is("stripe_session_id", null)
    .select("id")
    .maybeSingle();
  if (saved.error || !saved.data)
    throw new Error("Checkout not confirmed. Resume the saved order.");
  return { url: session.url };
}
