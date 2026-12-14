import { z } from "zod";
import { channelSchema } from "@/domain/channel-sales";
import { getConsoleAdminClient } from "./supabase-console.server";
import { channelConfigured, sendApprovedChannelReply } from "./meta-channel.server";

export function authorizedReplyAccounts() {
  const configured = {
    whatsapp: process.env["TRINITY_WHATSAPP_PHONE_ID"],
    messenger: process.env["TRINITY_MESSENGER_PAGE_ID"],
    instagram: process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"],
  };
  return Object.fromEntries(
    channelSchema.options
      .filter((channel) => channelConfigured(channel))
      .map((channel) => [channel, configured[channel] ?? ""]),
  );
}

export async function runAuthorizedReplyTick() {
  if (
    process.env["TRINITY_AUTO_REPLY_ENABLED"] !== "true" ||
    process.env["TRINITY_META_REPLY_ENABLED"] !== "true"
  )
    return { attempted: false, accepted: false };
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) throw new Error("HQ owner missing");
  const db = getConsoleAdminClient();
  const accounts = authorizedReplyAccounts();
  if (Object.keys(accounts).length === 0) throw new Error("No authorized reply account configured");
  const claim = await db.rpc("claim_trinity_auto_reply", {
    p_owner: owner,
    p_accounts: accounts,
  });
  if (claim.error) throw new Error("Authorized reply queue unavailable");
  if (!claim.data) return { attempted: false, accepted: false };
  const job = z
    .object({
      id: z.string().uuid(),
      token: z.string().uuid(),
      workspaceId: z.string().uuid(),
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
    // Unknown provider result is quarantined, never retried.
  }
  const finish = await db.rpc("finish_trinity_channel_reply", {
    p_workspace: job.workspaceId,
    p_id: job.id,
    p_token: job.token,
    p_reply: reply,
  });
  if (finish.error || finish.data !== true)
    throw new Error("Automatic reply requires reconciliation");
  return { attempted: true, accepted: reply !== null };
}
