import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { channelSchema } from "@/domain/channel-sales";
import { channelConfigured, sendApprovedChannelReply } from "@/services/meta-channel.server";
import { prepareChannelDraft } from "@/services/channel-sales-worker.server";
import { checkRateLimitEdge } from "./rate-limit.server";

async function hq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
export const listChannelSalesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await hq();
  const result = await ctx.db
    .from("trinity_channel_inbox")
    .select("id,channel,body,received_at,status,draft,offer_code,internal_note")
    .eq("workspace_id", ctx.workspaceId)
    .order("received_at", { ascending: false })
    .limit(30);
  if (result.error) throw new Error("Channel inbox unavailable. Apply migration 0064.");
  return {
    messages: z
      .array(
        z.object({
          id: z.string().uuid(),
          channel: channelSchema,
          body: z.string(),
          received_at: z.string(),
          status: z.string(),
          draft: z.string().nullable(),
          offer_code: z.string().nullable(),
          internal_note: z.string().nullable(),
        }),
      )
      .parse(result.data ?? []),
    channels: channelSchema.options.map((channel) => ({
      channel,
      configured: channelConfigured(channel),
    })),
    sendingEnabled: process.env["TRINITY_META_REPLY_ENABLED"] === "true",
  };
});
export const prepareChannelDraftFn = createServerFn({ method: "POST" })
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const ctx = await hq();
    if (!(await checkRateLimitEdge(ctx.db, "channel-draft:" + ctx.workspaceId, 3)).allowed)
      throw new Error("Draft limit reached");
    return prepareChannelDraft(data.id);
  });
export const sendChannelReplyFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(1000) }).parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    if (process.env["TRINITY_META_REPLY_ENABLED"] !== "true")
      throw new Error("Reply sending disabled");
    if (!(await checkRateLimitEdge(ctx.db, "channel-send:" + ctx.workspaceId, 3)).allowed)
      throw new Error("Reply limit reached");
    const claim = await ctx.db.rpc("claim_trinity_channel_reply", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_id: data.id,
      p_text: data.text,
    });
    if (claim.error)
      throw new Error("Reply blocked: check message window, opt-out or newer message");
    const job = z
      .object({
        id: z.string().uuid(),
        token: z.string().uuid(),
        channel: channelSchema,
        account_id: z.string(),
        sender_id: z.string(),
        approvedText: z.string(),
      })
      .parse(claim.data);
    let reply: string | null = null;
    try {
      reply = await sendApprovedChannelReply(
        job.channel,
        job.account_id,
        job.sender_id,
        job.approvedText,
      );
    } catch {
      /* uncertain: never retry */
    }
    const finish = await ctx.db.rpc("finish_trinity_channel_reply", {
      p_workspace: ctx.workspaceId,
      p_id: job.id,
      p_token: job.token,
      p_reply: reply,
    });
    if (finish.error || finish.data !== true)
      throw new Error("Reply outcome requires reconciliation");
    return { accepted: reply !== null };
  });
