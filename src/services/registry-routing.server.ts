import type { SupabaseClient } from "@supabase/supabase-js";
import {
  estimateTokensFromText,
  selectModelForTask,
  type RegistryModel,
  type RoutingMode,
  type TaskRequirements,
} from "@/domain/ai-router";
import {
  isDefiniteProviderRejection,
  isRegistryProvider,
  registryModelKey,
} from "@/domain/registry-provider";
import { GatewayError, isRegistryProviderConfigured, streamResponse } from "./ai-gateway.server";
import { executeNeokensChat } from "./neokens.server";

export function providerRejectionStatus(error: unknown): number | null {
  if (error instanceof GatewayError) return error.status;
  if (error instanceof Error) {
    const match = /^neokens_http_(\d{3})$/.exec(error.message);
    if (match?.[1]) return Number(match[1]);
  }
  return null;
}

async function runModel(
  model: RegistryModel,
  instructions: string,
  prompt: string,
  maxOutputTokens?: number,
) {
  if (!isRegistryProvider(model.provider)) throw new Error("Unsupported registry provider");
  if (model.provider === "neokens") {
    const result = await executeNeokensChat({
      model: model.modelId,
      systemInstructions: instructions,
      userPrompt: prompt,
      maxOutputTokens,
    });
    if (!result.text.trim()) throw new Error("Provider returned an empty response");
    return result;
  }
  const start = Date.now();
  const response = await streamResponse({
    provider: model.provider,
    model: model.modelId,
    instructions,
    input: [{ role: "user", content: prompt }],
  });
  let text = "";
  for await (const event of response) text += event.delta;
  if (!text.trim()) throw new Error("Provider returned an empty response");
  return {
    text,
    model: model.modelId,
    inputTokens: estimateTokensFromText(instructions + prompt),
    outputTokens: estimateTokensFromText(text),
    cachedTokens: 0,
    latencyMs: Date.now() - start,
  };
}

export async function runRegistryRoutedText(params: {
  db?: SupabaseClient | undefined;
  workspaceId?: string | undefined;
  models: readonly RegistryModel[];
  requirements: TaskRequirements;
  mode: RoutingMode;
  manualModelId?: string | undefined;
  instructions: string;
  prompt: string;
  maxOutputTokens?: number | undefined;
  disableFallback?: boolean | undefined;
}) {
  const blocked = new Set<string>();
  if (params.db && params.workspaceId) {
    const { data, error } = await params.db
      .from("trinity_model_health")
      .select("provider,model_id,blocked_until")
      .eq("workspace_id", params.workspaceId)
      .gt("blocked_until", new Date().toISOString());
    if (error) throw new Error("Provider health unavailable. Apply migration 0050.");
    for (const row of data ?? []) {
      blocked.add(registryModelKey(String(row.provider), String(row.model_id)));
    }
  }
  const eligible = params.models.filter(
    (m) =>
      isRegistryProvider(m.provider) &&
      isRegistryProviderConfigured(m.provider) &&
      !blocked.has(registryModelKey(m.provider, m.modelId)),
  );
  const first = selectModelForTask({
    models: eligible,
    requirements: params.requirements,
    mode: params.mode,
    manualModelId: params.manualModelId,
  });
  if (!first) throw new Error("configuration_required: no eligible configured model");
  const candidates = eligible.filter(
    (m) =>
      registryModelKey(m.provider, m.modelId) !== registryModelKey(first.provider, first.modelId),
  );
  const backup =
    params.mode === "manual" || params.disableFallback
      ? null
      : selectModelForTask({
          models: candidates,
          requirements: params.requirements,
          mode: params.mode,
        });

  async function record(model: RegistryModel, success: boolean, error: string, latency: number) {
    if (!params.db || !params.workspaceId) return;
    const result = await params.db.rpc("record_trinity_model_health", {
      p_workspace: params.workspaceId,
      p_provider: model.provider,
      p_model: model.modelId,
      p_success: success,
      p_error: error,
      p_latency: latency,
    });
    if (result.error) console.error("TRINITY provider health could not be saved");
  }

  const run = async (model: RegistryModel) => {
    const started = Date.now();
    try {
      const result = await runModel(
        model,
        params.instructions,
        params.prompt,
        params.maxOutputTokens,
      );
      await record(model, true, "", result.latencyMs);
      return { ...result, provider: model.provider };
    } catch (error) {
      const code = providerRejectionStatus(error);
      await record(
        model,
        false,
        code === null ? "uncertain_outcome" : String(code),
        Date.now() - started,
      );
      throw error;
    }
  };
  try {
    return { ...(await run(first)), usedFallback: false };
  } catch (error) {
    const status = providerRejectionStatus(error);
    if (!backup || status === null || !isDefiniteProviderRejection(status)) throw error;
    return { ...(await run(backup)), usedFallback: true };
  }
}
