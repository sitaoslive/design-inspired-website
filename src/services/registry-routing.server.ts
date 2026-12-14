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
import { z } from "zod";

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
  maxOutputTokens = 4096,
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
    return { ...result, usageReported: result.inputTokens > 0 && result.outputTokens > 0 };
  }
  const start = Date.now();
  const response = await streamResponse({
    provider: model.provider,
    model: model.modelId,
    instructions,
    maxOutputTokens,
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
    usageReported: false,
    latencyMs: Date.now() - start,
  };
}

export async function runRegistryRoutedText(params: {
  db?: SupabaseClient | undefined;
  workspaceId?: string | undefined;
  requestId?: string | undefined;
  agentId?: string | undefined;
  models: readonly RegistryModel[];
  requirements: TaskRequirements;
  mode: RoutingMode;
  manualModelId?: string | undefined;
  instructions: string;
  prompt: string;
  maxOutputTokens?: number | undefined;
  disableFallback?: boolean | undefined;
  preReserved?: boolean | undefined;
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
      (!params.db ||
        !params.workspaceId ||
        (m.inputPricePer1mCents !== null &&
          m.outputPricePer1mCents !== null &&
          m.designation !== "none")) &&
      m.modelFamily !== "embedding" &&
      !m.modelId.toLowerCase().includes("embedding") &&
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
    const db = params.db;
    const workspace = params.workspaceId;
    let attemptId: string | null = null;
    if (db && workspace && !params.preReserved) {
      const inputCap = new TextEncoder().encode(params.instructions + params.prompt).length + 1024;
      if (inputCap > 131072) throw new Error("Inference input exceeds the configured bound");
      const reserved = await db.rpc("reserve_trinity_inference", {
        p_workspace: workspace,
        p_request: params.requestId ?? crypto.randomUUID(),
        p_provider: model.provider,
        p_model: model.modelId,
        p_input: inputCap,
        p_output: params.maxOutputTokens ?? 4096,
      });
      if (reserved.error)
        throw new Error("Inference blocked: verify model pricing and available budget");
      attemptId = z.object({ attemptId: z.string().uuid() }).parse(reserved.data).attemptId;
    }
    const finish = async (outcome: string, input: number | null, output: number | null) => {
      if (!db || !workspace || !attemptId) return null;
      const settled = await db.rpc("finish_trinity_inference", {
        p_workspace: workspace,
        p_attempt: attemptId,
        p_outcome: outcome,
        p_input: input,
        p_output: output,
        p_latency: Date.now() - started,
        p_agent: params.agentId ?? null,
        p_category: params.requirements.category,
        p_mode: params.mode,
      });
      if (settled.error) throw new Error("Inference accounting requires reconciliation");
      return z
        .object({ settled: z.boolean(), costCents: z.number().int().nonnegative().optional() })
        .parse(settled.data);
    };
    let result: Awaited<ReturnType<typeof runModel>>;
    try {
      result = await runModel(model, params.instructions, params.prompt, params.maxOutputTokens);
    } catch (error) {
      const code = providerRejectionStatus(error);
      await finish(
        code !== null && isDefiniteProviderRejection(code) ? "rejected" : "uncertain",
        null,
        null,
      );
      await record(
        model,
        false,
        code === null ? "uncertain_outcome" : String(code),
        Date.now() - started,
      );
      throw error;
    }
    const settlement = await finish(
      "succeeded",
      result.usageReported ? result.inputTokens : null,
      result.usageReported ? result.outputTokens : null,
    );
    if (settlement && !settlement.settled)
      throw new Error("Inference usage requires reconciliation");
    await record(model, true, "", result.latencyMs);
    return {
      ...result,
      provider: model.provider,
      accountedCostCents: settlement?.costCents ?? null,
    };
  };
  try {
    return { ...(await run(first)), usedFallback: false };
  } catch (error) {
    const status = providerRejectionStatus(error);
    if (!backup || status === null || !isDefiniteProviderRejection(status)) throw error;
    return { ...(await run(backup)), usedFallback: true };
  }
}
