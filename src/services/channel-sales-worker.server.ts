import { z } from "zod";
import { getConsoleAdminClient } from "./supabase-console.server";
import { readGrowthOffers } from "./trinity-growth.server";
import { executeIntelligentTask } from "./trinity-intelligence.server";
import { SALES_POLICY, salesProposalSchema } from "@/domain/channel-sales";
import { buildSalesConversation } from "@/domain/sales-conversation";
import { runAuthorizedReplyTick } from "./auto-channel-reply.server";

export async function prepareChannelDraft(id: string | null = null) {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) throw new Error("HQ owner not configured");
  const db = getConsoleAdminClient();
  const claim = await db.rpc("claim_trinity_channel_draft", { p_owner: owner, p_id: id });
  if (claim.error) throw new Error("Channel draft queue unavailable");
  if (!claim.data) return { processed: false };
  const job = z
    .object({
      id: z.string().uuid(),
      workspaceId: z.string().uuid(),
      token: z.string().uuid(),
      body: z.string(),
      channel: z.string(),
    })
    .parse(claim.data);
  let reply: string | null = null,
    offer: string | null = null,
    note = "Draft requires human review";
  try {
    const catalogue = (await readGrowthOffers(db))
      .filter((item) => item.active)
      .slice(0, 20)
      .map(({ code, name, description, deliverables }) => ({
        code,
        name,
        description,
        deliverables,
      }));
    const { data: current, error: currentError } = await db
      .from("trinity_channel_inbox")
      .select("account_id,sender_id,received_at")
      .eq("id", job.id)
      .eq("workspace_id", job.workspaceId)
      .eq("channel", job.channel)
      .eq("claim_token", job.token)
      .single();
    if (currentError || !current) throw new Error("Current conversation unavailable");
    const { data: history, error: historyError } = await db
      .from("trinity_channel_inbox")
      .select("body,draft,status,received_at")
      .eq("workspace_id", job.workspaceId)
      .eq("channel", job.channel)
      .eq("account_id", current.account_id)
      .eq("sender_id", current.sender_id)
      .lt("received_at", current.received_at)
      .gte("received_at", new Date(Date.parse(current.received_at) - 7 * 86400000).toISOString())
      .order("received_at", { ascending: false })
      .limit(8);
    if (historyError) throw new Error("Conversation history unavailable");
    const result = await executeIntelligentTask({
      db,
      workspaceId: job.workspaceId,
      userId: owner,
      agentId: "closer",
      taskCategory: "simple_conversation",
      routingMode: "economy",
      instructions: SALES_POLICY,
      prompt: JSON.stringify({
        currentInboundMessage: job.body,
        channel: job.channel,
        activeCatalogue: catalogue,
        priorConversation: buildSalesConversation(history ?? []),
      }),
      skipCache: true,
    });
    const proposal = salesProposalSchema.parse(JSON.parse(result.text));
    if (proposal.offerCode && !catalogue.some((item) => item.code === proposal.offerCode))
      throw new Error("Unsupported offer");
    // No numerical prices, discounts, links or payment details in an automatically generated response.
    if (
      /(?:https?:\/\/|www\.|[$€£]|\b\d+[.,]?\d*\s*(?:usd|eur|dollars?|dólares?|%))/i.test(
        proposal.reply,
      )
    )
      throw new Error("Financial terms require human review");
    reply = proposal.reply;
    offer = proposal.offerCode;
    note = proposal.nextAction + ": " + proposal.note;
  } catch {
    note = "Draft unavailable or requires commercial review";
  }
  const saved = await db.rpc("finish_trinity_channel_draft", {
    p_workspace: job.workspaceId,
    p_id: job.id,
    p_token: job.token,
    p_draft: reply,
    p_offer: offer,
    p_note: note,
  });
  if (saved.error || saved.data !== true) throw new Error("Draft outcome requires review");
  return { processed: true, drafted: reply !== null };
}

export async function runChannelSalesTick() {
  const auto = await runAuthorizedReplyTick();
  if (auto.attempted)
    return {
      processed: true,
      autoReplyAttempted: true,
      status: auto.accepted ? "accepted" : "review",
    };
  if (process.env["TRINITY_CHANNEL_DRAFT_WORKER_ENABLED"] !== "true") return { processed: false };
  return prepareChannelDraft();
}
