import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { clientBriefSchema, compileClientBrief } from "@/domain/client-education";
import { hostedProfileSchema } from "@/domain/hosted-agent";

const revision = z.object({
  id: z.string().uuid(),
  state: z.enum(["pending", "approved", "rejected"]),
  created_at: z.string(),
  proposed_knowledge: z.string(),
});
const agent = z.object({
  id: z.string().uuid(),
  name: z.string(),
  state: z.enum(["draft", "active", "paused"]),
  knowledge_version: z.number().int().positive(),
  profile: hostedProfileSchema,
});
async function hq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
export const getClientEducationFn = createServerFn({ method: "GET" }).handler(async () => {
  const customer = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const rows = await db
    .from("trinity_hosted_agents")
    .select("id,name,state,knowledge_version,profile")
    .eq("customer_id", customer)
    .in("state", ["draft", "active"])
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(30);
  if (rows.error) throw new Error("Business education unavailable");
  return Promise.all(
    z
      .array(agent)
      .parse(rows.data ?? [])
      .map(async (a) => {
        const last = await db
          .from("trinity_agent_knowledge_revisions")
          .select("id,state,created_at,proposed_knowledge")
          .eq("agent_id", a.id)
          .eq("customer_id", customer)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (last.error) throw new Error("Knowledge history unavailable");
        return {
          id: a.id,
          name: a.name,
          state: a.state,
          version: a.knowledge_version,
          approvedKnowledge: a.profile.approvedKnowledge,
          latest: last.data ? revision.parse(last.data) : null,
        };
      }),
  );
});
export const submitClientEducationFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    z
      .object({
        id: z.string().uuid(),
        version: z.number().int().positive(),
        brief: clientBriefSchema,
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const customer = await requireCustomerUserId();
    const knowledge = compileClientBrief(data.brief);
    const r = await getConsoleAdminClient().rpc("submit_trinity_agent_knowledge", {
      p_customer: customer,
      p_agent: data.id,
      p_version: data.version,
      p_knowledge: knowledge,
    });
    if (r.error)
      throw new Error(
        "Knowledge not submitted. Refresh your business workspace; an existing review or expired access may prevent changes.",
      );
    return { id: z.string().uuid().parse(r.data) };
  });
export const listClientEducationReviewsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await hq();
  const rows = await ctx.db
    .from("trinity_hosted_agents")
    .select("id,name,profile,knowledge_version")
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (rows.error) throw new Error("Client education unavailable");
  const agents = z
    .array(agent.pick({ id: true, name: true, profile: true, knowledge_version: true }))
    .parse(rows.data ?? []);
  if (!agents.length) return [];
  const reviews = await ctx.db
    .from("trinity_agent_knowledge_revisions")
    .select("id,agent_id,state,created_at,proposed_knowledge,base_version")
    .in(
      "agent_id",
      agents.map((a) => a.id),
    )
    .eq("state", "pending")
    .order("created_at")
    .limit(50);
  if (reviews.error) throw new Error("Review queue unavailable");
  return z
    .array(revision.extend({ agent_id: z.string().uuid(), base_version: z.number().int() }))
    .parse(reviews.data ?? [])
    .flatMap((r) => {
      const a = agents.find((item) => item.id === r.agent_id);
      return a
        ? [
            {
              ...r,
              name: a.name,
              current: a.profile.approvedKnowledge,
              version: a.knowledge_version,
            },
          ]
        : [];
    });
});
export const reviewClientEducationFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    z
      .object({
        agentId: z.string().uuid(),
        revisionId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    const r = await ctx.db.rpc("review_trinity_agent_knowledge", {
      p_owner: ctx.userId,
      p_agent: data.agentId,
      p_revision: data.revisionId,
      p_decision: data.decision,
    });
    if (r.error || r.data !== true)
      throw new Error("Review not saved. Refresh the pending knowledge.");
    return { reviewed: true };
  });
