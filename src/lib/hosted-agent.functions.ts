import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { HOSTED_AGENT_POLICY, hostedProfileSchema } from "@/domain/hosted-agent";
import { buildCatalogueEvidence } from "@/domain/client-catalogue";

async function hq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
const row = z.object({
  id: z.string().uuid(),
  name: z.string(),
  state: z.string(),
  turn_limit: z.number(),
  expires_at: z.string(),
});
export const listHostedAdminFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await hq();
  const r = await ctx.db
    .from("trinity_hosted_agents")
    .select("id,name,state,turn_limit,expires_at")
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (r.error) throw new Error("Agent Factory unavailable. Apply migration 0065.");
  return z.array(row).parse(r.data ?? []);
});
export const provisionHostedAgentFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        email: z.string().email().max(255),
        name: z.string().trim().min(1).max(120),
        profile: hostedProfileSchema,
        turns: z.number().int().min(1).max(1000),
        days: z.number().int().min(1).max(90),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    const r = await ctx.db.rpc("provision_trinity_agent", {
      p_owner: ctx.userId,
      p_email: data.email,
      p_name: data.name,
      p_profile: data.profile,
      p_turns: data.turns,
      p_days: data.days,
    });
    if (r.error)
      throw new Error(
        "Provisioning failed. Confirm the customer has a verified account and review the configuration.",
      );
    return { created: true };
  });
export const setHostedStateFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ id: z.string().uuid(), state: z.enum(["active", "paused"]) }).parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    const r = await ctx.db.rpc("set_trinity_agent_state", {
      p_owner: ctx.userId,
      p_id: data.id,
      p_state: data.state,
    });
    if (r.error || r.data !== true) throw new Error("State not changed");
    return { updated: true };
  });
export const listCustomerHostedFn = createServerFn({ method: "GET" }).handler(async () => {
  const customer = await requireCustomerUserId();
  if (process.env["TRINITY_HOSTED_AGENTS_ENABLED"] !== "true") return [];
  const r = await getConsoleAdminClient()
    .from("trinity_hosted_agents")
    .select("id,name,state,turn_limit,expires_at")
    .eq("customer_id", customer)
    .eq("state", "active")
    .gt("expires_at", new Date().toISOString())
    .limit(30);
  if (r.error) throw new Error("Agent access unavailable");
  return z.array(row).parse(r.data ?? []);
});
export const askHostedAgentFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: z.string().uuid(),
        requestId: z.string().uuid(),
        question: z.string().trim().min(1).max(2000),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const customer = await requireCustomerUserId();
    if (process.env["TRINITY_HOSTED_AGENTS_ENABLED"] !== "true")
      throw new Error("Agent runtime disabled");
    const db = getConsoleAdminClient();
    const claim = await db.rpc("claim_trinity_agent_turn", {
      p_customer: customer,
      p_agent: data.id,
      p_request: data.requestId,
      p_question: data.question,
    });
    if (claim.error) throw new Error("Agent unavailable or allowance exhausted");
    const job = z
      .discriminatedUnion("state", [
        z.object({
          state: z.literal("claimed"),
          turnId: z.string().uuid(),
          workspaceId: z.string().uuid(),
          profile: hostedProfileSchema,
          name: z.string(),
        }),
        z.object({ state: z.literal("complete"), answer: z.string() }),
        z.object({ state: z.enum(["running", "review"]), answer: z.null() }),
      ])
      .parse(claim.data);
    if (job.state === "complete") return { answer: job.answer };
    if (job.state !== "claimed")
      throw new Error("This request is already processing or requires review");
    let answer: string | null = null;
    try {
      const products = await db
        .from("trinity_client_products")
        .select("id,sku,title,details,currency,price_minor,stock,state,revision", {
          count: "exact",
        })
        .eq("customer_id", customer)
        .eq("agent_id", data.id)
        .eq("state", "available")
        .order("updated_at", { ascending: false })
        .limit(20);
      if (products.error || products.count === null)
        throw new Error("Business catalogue unavailable");
      const catalogue = buildCatalogueEvidence(products.data ?? [], products.count);
      const result = await executeIntelligentTask({
        db,
        workspaceId: job.workspaceId,
        userId: customer,
        agentId: "hosted:" + data.id,
        taskCategory: "simple_conversation",
        routingMode: "economy",
        instructions: HOSTED_AGENT_POLICY,
        prompt: JSON.stringify({ profile: job.profile, catalogue, question: data.question }),
        skipCache: true,
      });
      answer = result.text.trim().slice(0, 16000) || null;
    } catch {
      /* do not replay a paid inference */
    }
    const saved = await db.rpc("finish_trinity_agent_turn", {
      p_customer: customer,
      p_turn: job.turnId,
      p_answer: answer,
    });
    if (saved.error || saved.data !== true || !answer)
      throw new Error("Agent response requires review");
    return { answer };
  });
