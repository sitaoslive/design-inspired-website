import { z } from "zod";
import { getConsoleAdminClient } from "./supabase-console.server";
import { executeNeokensChat, getNeokensConfig } from "./neokens.server";
import {
  SPRINT_INSTRUCTIONS,
  sprintBriefSchema,
  sprintResultSchema,
} from "@/domain/content-sprint";
import { redactSensitiveContext } from "@/domain/ai-router";

const claimSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  token: z.string().uuid(),
  brief: sprintBriefSchema,
  model: z.string(),
  reservationCents: z.number().int().positive(),
});

export async function runContentSprintTick() {
  if (process.env["TRINITY_SPRINT_WORKER_ENABLED"] !== "true")
    return { processed: 0, enabled: false };
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  const model = process.env["TRINITY_SPRINT_MODEL"];
  const maxCost = Number(process.env["TRINITY_SPRINT_MAX_COST_CENTS"]);
  if (
    !owner ||
    !model ||
    !getNeokensConfig().configured ||
    !Number.isSafeInteger(maxCost) ||
    maxCost < 1 ||
    maxCost > 500
  )
    throw new Error("Content Sprint worker configuration incomplete");
  const db = getConsoleAdminClient();
  const { data, error } = await db.rpc("claim_trinity_sprint", {
    p_owner: owner,
    p_model: model,
    p_max_cost: maxCost,
  });
  if (error) throw new Error("Content Sprint queue unavailable");
  if (!data) return { processed: 0, enabled: true };
  const job = claimSchema.parse(data);
  try {
    const prompt = redactSensitiveContext(JSON.stringify(job.brief));
    if (new TextEncoder().encode(SPRINT_INSTRUCTIONS + prompt).length > 11000)
      throw new Error("Brief exceeds generation budget");
    const response = await executeNeokensChat({
      model: job.model,
      systemInstructions: SPRINT_INSTRUCTIONS,
      userPrompt: prompt,
      maxOutputTokens: 4096,
      timeoutMs: 45000,
    });
    const decoded: unknown = JSON.parse(response.text.trim());
    const result = sprintResultSchema.parse(decoded);
    const finish = await db.rpc("finish_trinity_sprint", {
      p_order: job.id,
      p_token: job.token,
      p_result: result,
      p_input: response.inputTokens,
      p_output: response.outputTokens,
      p_latency: response.latencyMs,
    });
    if (finish.error || finish.data !== true)
      throw new Error("Generation outcome requires reconciliation");
    return { processed: 1, enabled: true, delivered: true };
  } catch {
    const failed = await db.rpc("review_failed_trinity_sprint", {
      p_order: job.id,
      p_token: job.token,
    });
    if (failed.error) throw new Error("Content Sprint failure requires reconciliation");
    return { processed: 1, enabled: true, delivered: false };
  }
}
