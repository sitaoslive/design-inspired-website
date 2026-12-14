import { createServerFn } from "@tanstack/react-start";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";

const env = (key: string) => Boolean(process.env[key]?.trim());
const on = (key: string) => process.env[key] === "true";

export const readAgencyReadinessFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  const hq = await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId).catch(() => "unavailable");
  const [inbox, channels, orders, posts, models, gateway] = await Promise.all([
    ctx.db
      .from("agency_inbound")
      .select("id", { head: true })
      .eq("workspace_id", ctx.workspaceId)
      .limit(1),
    ctx.db
      .from("trinity_channel_inbox")
      .select("id", { head: true })
      .eq("workspace_id", ctx.workspaceId)
      .limit(1),
    ctx.db
      .from("quick_product_orders")
      .select("id", { head: true })
      .eq("workspace_id", ctx.workspaceId)
      .limit(1),
    ctx.db
      .from("trinity_social_posts")
      .select("id", { head: true })
      .eq("workspace_id", ctx.workspaceId)
      .limit(1),
    ctx.db
      .from("ai_model_registry")
      .select("model_id", { count: "exact", head: true })
      .eq("workspace_id", ctx.workspaceId)
      .eq("provider", "neokens")
      .eq("enabled", true)
      .eq("available", true)
      .not("last_pricing_verified_at", "is", null)
      .not("input_price_per_1m_cents", "is", null)
      .not("output_price_per_1m_cents", "is", null),
    ctx.db
      .from("neokens_gateway_config")
      .select("status,daily_limit_cents,weekly_limit_cents,monthly_limit_cents")
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle(),
  ]);
  const cash =
    !gateway.error &&
    gateway.data?.status !== "disconnected" &&
    [
      gateway.data?.daily_limit_cents,
      gateway.data?.weekly_limit_cents,
      gateway.data?.monthly_limit_cents,
    ].every((v) => typeof v === "number" && v > 0);
  const billing = process.env["TRINITY_SOCIAL_BILLING_WORKSPACE_ID"] === ctx.workspaceId;
  const messaging = process.env["TRINITY_INSTAGRAM_OWNER_WORKSPACE_ID"] === ctx.workspaceId;
  const checks = [
    {
      name: "Private HQ binding",
      ready: hq === "bound",
      action: "Bind the designated platform owner to this workspace.",
    },
    {
      name: "Neokens budget and prices",
      ready: env("NEOKENS_API_KEY") && !models.error && (models.count ?? 0) > 0 && cash && billing,
      action: "Configure API key, verified model prices and positive HQ spending caps.",
    },
    {
      name: "Paid Express products",
      ready:
        !orders.error &&
        billing &&
        env("STRIPE_SECRET_KEY") &&
        env("STRIPE_WEBHOOK_SECRET") &&
        env("TRINITY_PUBLIC_ORIGIN") &&
        on("TRINITY_QUICK_ORDERS_ENABLED"),
      action: "Apply migrations; set billing workspace, Stripe prices, webhook and checkout mode.",
    },
    {
      name: "Meta direct-message inbox",
      ready:
        on("TRINITY_META_INBOX_ENABLED") &&
        !channels.error &&
        hq === "bound" &&
        env("TRINITY_META_APP_SECRET") &&
        env("TRINITY_META_VERIFY_TOKEN") &&
        env("TRINITY_META_GRAPH_VERSION"),
      action: "Enable the signed Channel Sales webhook and verify account credentials.",
    },
    {
      name: "Instagram comment concierge / legacy inbox",
      ready:
        !inbox.error &&
        messaging &&
        on("TRINITY_INBOX_ENABLED") &&
        env("TRINITY_META_APP_SECRET") &&
        (on("TRINITY_META_INBOX_ENABLED")
          ? env("TRINITY_META_VERIFY_TOKEN")
          : env("TRINITY_META_WEBHOOK_VERIFY_TOKEN")) &&
        env("TRINITY_META_API_VERSION"),
      action:
        "Apply inbox migration; configure the designated workspace. When Channel Sales is enabled, this inbox processes comments only.",
    },
    {
      name: "WhatsApp Business",
      ready: env("TRINITY_WHATSAPP_PHONE_ID") && env("TRINITY_WHATSAPP_ACCESS_TOKEN"),
      action: "Connect the business phone ID and authorized access token.",
    },
    {
      name: "Instagram",
      ready:
        env("TRINITY_INSTAGRAM_ACCOUNT_ID") &&
        env("TRINITY_INSTAGRAM_ACCESS_TOKEN") &&
        (env("TRINITY_META_GRAPH_VERSION") || env("TRINITY_INSTAGRAM_API_VERSION")),
      action: "Connect owned professional account and check permissions.",
    },
    {
      name: "Messenger",
      ready: env("TRINITY_MESSENGER_PAGE_ID") && env("TRINITY_MESSENGER_PAGE_TOKEN"),
      action: "Connect owned Facebook Page with messaging permission.",
    },
    {
      name: "YouTube",
      ready:
        !posts.error &&
        on("TRINITY_SOCIAL_WORKER_ENABLED") &&
        [
          "TRINITY_YOUTUBE_CHANNEL_ID",
          "TRINITY_YOUTUBE_CLIENT_ID",
          "TRINITY_YOUTUBE_CLIENT_SECRET",
          "TRINITY_YOUTUBE_REFRESH_TOKEN",
        ].every(env),
      action: "Authorize channel and enable the approved publishing worker.",
    },
    {
      name: "Production and visual QA",
      ready:
        billing &&
        messaging &&
        cash &&
        env("FAL_KEY") &&
        on("TRINITY_UNATTENDED_PRODUCTION_ENABLED") &&
        on("TRINITY_RENDER_VISION_ENABLED") &&
        env("TRINITY_RENDER_VISION_MODEL"),
      action: "Configure render/QA limits and verify provider models before generating.",
    },
    {
      name: "Audio finishing",
      ready:
        on("TRINITY_SOCIAL_MASTER_ENABLED") &&
        on("TRINITY_SOCIAL_AUDIO_ENABLED") &&
        on("TRINITY_AUDIO_COMMERCIAL_RIGHTS_CONFIRMED") &&
        [
          "TRINITY_SOCIAL_VOICE",
          "TRINITY_SOCIAL_TTS_MAX_CENTS",
          "TRINITY_SOCIAL_MUSIC_MAX_CENTS",
          "TRINITY_SOCIAL_NORMALIZE_MAX_CENTS",
        ].every(env),
      action: "Approve voice and music rights and configure soundtrack cost ceilings.",
    },
    {
      name: "Apify research",
      ready:
        env("APIFY_API_TOKEN") &&
        on("TRINITY_ENABLE_PAID_RESEARCH") &&
        on("TRINITY_APIFY_RESEARCH_ENABLED") &&
        env("TRINITY_APIFY_MAX_RUN_CENTS") &&
        billing &&
        cash,
      action:
        "Deploy research ledger, configure token and explicit spending limits; verify the account from Market Intelligence.",
    },
  ];
  return {
    checks,
    liveCheckout: on("TRINITY_QUICK_ORDERS_LIVE_MODE"),
    autoReply: on("TRINITY_META_INBOX_ENABLED")
      ? on("TRINITY_AUTO_REPLY_ENABLED") && on("TRINITY_META_REPLY_ENABLED")
      : on("TRINITY_INBOX_AUTOREPLY_ENABLED"),
  };
});
