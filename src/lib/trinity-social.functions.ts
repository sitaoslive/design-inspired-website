import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { approvedMediaUrl, socialChannelSchema, socialDraftSchema } from "@/domain/social-post";
import { probeSocialConnection, readSocialMetrics } from "@/services/social-provider.server";
import { checkRateLimitEdge } from "./rate-limit.server";

async function owner() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
const rowSchema = z.object({
  id: z.string().uuid(),
  channel: socialChannelSchema,
  account_id: z.string(),
  title: z.string(),
  caption: z.string(),
  asset_url: z.string(),
  campaign: z.string(),
  privacy: z.string(),
  made_for_kids: z.boolean(),
  synthetic_media: z.boolean(),
  scheduled_for: z.string(),
  status: z.string(),
  provider_id: z.string().nullable(),
  metrics: z
    .object({
      likes: z.number().nullable(),
      comments: z.number().nullable(),
      views: z.number().nullable(),
    })
    .nullable(),
  metrics_at: z.string().nullable(),
  error_code: z.string().nullable(),
});
export const listSocialPostsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await owner();
  const result = await ctx.db
    .from("trinity_social_posts")
    .select(
      "id,channel,account_id,title,caption,asset_url,campaign,privacy,made_for_kids,synthetic_media,scheduled_for,status,provider_id,metrics,metrics_at,error_code",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("owner_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (result.error) throw new Error("Publishing queue unavailable");
  return {
    posts: z.array(rowSchema).parse(result.data ?? []),
    workerEnabled: process.env["TRINITY_SOCIAL_WORKER_ENABLED"] === "true",
  };
});
export const createSocialDraftFn = createServerFn({ method: "POST" })
  .inputValidator((data) => socialDraftSchema.parse(data))
  .handler(async ({ data }) => {
    const ctx = await owner();
    const accountId =
      data.channel === "instagram"
        ? process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"]
        : process.env["TRINITY_YOUTUBE_CHANNEL_ID"];
    if (!accountId) throw new Error("Configure the target account before drafting.");
    const asset = approvedMediaUrl(data.assetUrl, process.env["TRINITY_SOCIAL_MEDIA_ORIGIN"] ?? "");
    if (!asset) throw new Error("Upload the reviewed MP4 to your approved media origin first.");
    if (Date.parse(data.scheduledFor) > Date.now() + 30 * 86400000)
      throw new Error("Schedule within 30 days");
    const result = await ctx.db.from("trinity_social_posts").insert({
      workspace_id: ctx.workspaceId,
      owner_id: ctx.userId,
      channel: data.channel,
      account_id: accountId,
      title: data.title,
      caption: data.caption,
      asset_url: asset,
      campaign: data.campaign.toLowerCase(),
      privacy: data.privacy,
      made_for_kids: data.madeForKids,
      synthetic_media: data.syntheticMedia,
      scheduled_for: data.scheduledFor,
    });
    if (result.error) throw new Error("Draft not saved");
    return { saved: true };
  });
export const decideSocialPostFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["approve", "cancel"]),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const ctx = await owner();
    const result = await ctx.db
      .from("trinity_social_posts")
      .update(
        data.action === "approve"
          ? { status: "approved", approved_at: new Date().toISOString() }
          : { status: "canceled" },
      )
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_id", ctx.userId)
      .eq("id", data.id)
      .in("status", data.action === "approve" ? ["draft"] : ["draft", "approved", "waiting"])
      .select("id")
      .maybeSingle();
    if (result.error || !result.data)
      throw new Error("Post has changed or is already processing; refresh.");
    return { saved: true };
  });
export const checkSocialConnectionFn = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ channel: socialChannelSchema }).parse(data))
  .handler(async ({ data }) => {
    const ctx = await owner();
    if (!(await checkRateLimitEdge(ctx.db, "social-probe:" + ctx.workspaceId, 3)).allowed)
      throw new Error("Connection check limit reached.");
    return { channel: data.channel, ...(await probeSocialConnection(data.channel)) };
  });
export const refreshSocialMetricsFn = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const ctx = await owner();
    if (!(await checkRateLimitEdge(ctx.db, "social-metrics:" + ctx.workspaceId, 5)).allowed)
      throw new Error("Analytics refresh limit reached.");
    const result = await ctx.db
      .from("trinity_social_posts")
      .select("channel,provider_id,account_id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_id", ctx.userId)
      .eq("id", data.id)
      .eq("status", "posted")
      .single();
    if (result.error || !result.data || typeof result.data.provider_id !== "string")
      throw new Error("Published post unavailable");
    const metrics = await readSocialMetrics(
      socialChannelSchema.parse(result.data.channel),
      result.data.provider_id,
      z.string().parse(result.data.account_id),
    );
    const saved = await ctx.db
      .from("trinity_social_posts")
      .update({ metrics, metrics_at: new Date().toISOString() })
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_id", ctx.userId)
      .eq("id", data.id)
      .eq("provider_id", result.data.provider_id);
    if (saved.error) throw new Error("Metrics could not be saved");
    return { saved: true };
  });
