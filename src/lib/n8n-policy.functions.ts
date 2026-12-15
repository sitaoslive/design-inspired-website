import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { n8nPolicyInput, n8nPolicyRecord } from "@/domain/n8n-reviewed-policy";
import { requirePlatformOwner } from "./admin-settings.server";
import { legacyN8nScope, verifiedHqWorkspace } from "@/services/legacy-n8n-scope.server";

async function privateOwner() {
  const ctx = await requirePlatformOwner();
  if ((await verifiedHqWorkspace(ctx.db)) !== ctx.workspaceId)
    throw new Error("Verified private HQ required");
  return ctx;
}

export const getN8nPoliciesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await privateOwner();
  const [result, scope] = await Promise.all([
    ctx.db
      .from("trinity_n8n_budget_policies")
      .select("kind,revision,enabled,max_cost_cents,reviewed_at,review_evidence")
      .eq("workspace_id", ctx.workspaceId)
      .order("kind"),
    legacyN8nScope(ctx.db),
  ]);
  if (result.error) throw new Error("Workflow cost policies unavailable");
  return {
    policies: z.array(n8nPolicyRecord).parse(result.data ?? []),
    dispatchConfigured: scope?.workspaceId === ctx.workspaceId,
  };
});

export const saveN8nPolicyFn = createServerFn({ method: "POST" })
  .inputValidator((raw) => n8nPolicyInput.parse(raw))
  .handler(async ({ data }) => {
    const ctx = await privateOwner();
    const result = await ctx.db.rpc("save_trinity_n8n_policy", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_kind: data.kind,
      p_revision: data.revision,
      p_enabled: data.enabled,
      p_max_cost: data.maxCostCents,
      p_evidence: data.evidence,
    });
    if (result.error || typeof result.data !== "number")
      throw new Error("Policy not saved. Refresh and review the current revision.");
    return { revision: result.data };
  });
