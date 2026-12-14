import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { authorizedReplyAccounts } from "@/services/auto-channel-reply.server";
import { channelSchema, isOptOut } from "@/domain/channel-sales";

async function hq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
export const listAutoRulesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await hq();
  const rows = await ctx.db
    .from("trinity_reply_rules")
    .select("id,channel,trigger_text,reply_text,enabled,expires_at")
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (rows.error) throw new Error("Apply migration 0068 to use automatic replies");
  return {
    enabled:
      process.env["TRINITY_AUTO_REPLY_ENABLED"] === "true" &&
      process.env["TRINITY_META_REPLY_ENABLED"] === "true",
    rules: z
      .array(
        z.object({
          id: z.string().uuid(),
          channel: channelSchema,
          trigger_text: z.string(),
          reply_text: z.string(),
          enabled: z.boolean(),
          expires_at: z.string(),
        }),
      )
      .parse(rows.data ?? []),
    channels: channelSchema.options.filter((channel) =>
      Boolean(authorizedReplyAccounts()[channel]),
    ),
  };
});
export const createAutoRuleFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    z
      .object({
        channel: channelSchema,
        trigger: z.string().trim().min(3).max(300),
        reply: z.string().trim().min(5).max(1000),
        days: z.number().int().min(1).max(30),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    const account = authorizedReplyAccounts()[data.channel];
    if (!account || isOptOut(data.trigger))
      throw new Error("Verified account and eligible inbound question required");
    const result = await ctx.db.rpc("create_trinity_reply_rule", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_channel: data.channel,
      p_account: account,
      p_trigger: data.trigger,
      p_reply: data.reply,
      p_days: data.days,
    });
    if (result.error)
      throw new Error("Rule not created: check duplicate question, expiry and rule limit");
    return { created: true };
  });
export const disableAutoRuleFn = createServerFn({ method: "POST" })
  .inputValidator((raw) => z.object({ id: z.string().uuid() }).parse(raw))
  .handler(async ({ data }) => {
    const ctx = await hq();
    const result = await ctx.db
      .from("trinity_reply_rules")
      .update({ enabled: false })
      .eq("workspace_id", ctx.workspaceId)
      .eq("owner_id", ctx.userId)
      .eq("id", data.id)
      .select("id")
      .maybeSingle();
    if (result.error || !result.data) throw new Error("Rule not disabled");
    return { disabled: true };
  });
