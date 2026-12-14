import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { REGISTRY_PROVIDERS } from "@/domain/registry-provider";
import { isRegistryProviderConfigured } from "@/services/ai-gateway.server";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

const modelSchema = z.object({
  provider: z.enum(REGISTRY_PROVIDERS),
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200),
  designation: z.enum(["preferred", "premium", "economy", "backup", "restricted", "none"]),
  inputPriceCents: z.number().int().min(0).max(100000000),
  outputPriceCents: z.number().int().min(0).max(100000000),
  pricingSource: z.string().trim().min(3).max(500),
  enabled: z.boolean(),
  supportsStructuredOutput: z.boolean(),
});

export const getTrinityProviderRegistryFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const [models, health] = await Promise.all([
    ctx.db
      .from("ai_model_registry")
      .select(
        "provider,model_id,display_name,designation,input_price_per_1m_cents,output_price_per_1m_cents,pricing_source,enabled,supports_structured_output",
      )
      .eq("workspace_id", ctx.workspaceId)
      .order("provider")
      .limit(200),
    ctx.db
      .from("trinity_model_health")
      .select("provider,model_id,successful_calls,failed_calls,blocked_until,last_latency_ms")
      .eq("workspace_id", ctx.workspaceId)
      .limit(200),
  ]);
  if (models.error || health.error) throw new Error("Provider registry unavailable");
  return {
    providers: REGISTRY_PROVIDERS.map((provider) => ({
      provider,
      configured: isRegistryProviderConfigured(provider),
    })),
    models: (models.data ?? []).map((m) => ({
      provider: String(m.provider),
      modelId: String(m.model_id),
      displayName: String(m.display_name),
      designation: String(m.designation),
      inputPriceCents:
        typeof m.input_price_per_1m_cents === "number" ? m.input_price_per_1m_cents : null,
      outputPriceCents:
        typeof m.output_price_per_1m_cents === "number" ? m.output_price_per_1m_cents : null,
      pricingSource: String(m.pricing_source ?? ""),
      enabled: Boolean(m.enabled),
      supportsStructuredOutput: Boolean(m.supports_structured_output),
    })),
    health: (health.data ?? []).map((h) => ({
      provider: String(h.provider),
      modelId: String(h.model_id),
      successes: Number(h.successful_calls),
      failures: Number(h.failed_calls),
      blockedUntil: typeof h.blocked_until === "string" ? h.blocked_until : null,
      latencyMs: Number(h.last_latency_ms ?? 0),
      coolingDown: typeof h.blocked_until === "string" && Date.parse(h.blocked_until) > Date.now(),
    })),
  };
});

export const saveTrinityProviderModelFn = createServerFn({ method: "POST" })
  .inputValidator((data) => modelSchema.parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireWorkspaceMember();
    if (ctx.role !== "owner") throw new Error("Owner access required");
    const { error } = await ctx.db.from("ai_model_registry").upsert(
      {
        workspace_id: ctx.workspaceId,
        provider: data.provider,
        model_id: data.modelId,
        display_name: data.displayName,
        designation: data.designation,
        input_price_per_1m_cents: data.inputPriceCents,
        output_price_per_1m_cents: data.outputPriceCents,
        pricing_source: data.pricingSource,
        last_pricing_verified_at: new Date().toISOString(),
        enabled: data.enabled,
        available: true,
        supports_structured_output: data.supportsStructuredOutput,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,provider,model_id" },
    );
    if (error) throw new Error("Provider model configuration not saved");
    return { saved: true };
  });
