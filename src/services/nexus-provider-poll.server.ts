import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { checkApifyResearchResult } from "./apify-recovery.server";
import { normalizeProviderObservation } from "@/domain/provider-observation";
import {
  getFalRequestResult,
  getFalRequestStatus,
  getLtxGenerationStatus,
} from "./external-adapters.server";

const pollSchema = z.object({
  nodeId: z.string().uuid(),
  graphId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  actorId: z.string().uuid(),
  capability: z.enum(["ltx_video", "fal_image", "apify_research"]),
  requestId: z.string().regex(/^[A-Za-z0-9_.:-]{1,200}$/),
  modelId: z.string().nullable(),
});

export async function pollSavedNexusRequest(db: SupabaseClient) {
  const { data, error } = await db.rpc("claim_nexus_provider_poll");
  if (error) throw new Error("Provider polling queue unavailable");
  if (!data) return false;
  const job = pollSchema.parse(data);
  let observation;
  if (job.capability === "ltx_video") {
    observation = normalizeProviderObservation(await getLtxGenerationStatus(job.requestId));
  } else if (job.capability === "apify_research") {
    if (job.modelId !== "apify/google-search-scraper")
      throw new Error("Unsupported research actor");
    observation = await checkApifyResearchResult(job.requestId);
  } else {
    if (job.modelId !== "fal-ai/flux/schnell") throw new Error("Unsupported image provider model");
    const status = await getFalRequestStatus(job.modelId, job.requestId);
    const result =
      status && typeof status === "object" && "status" in status && status.status === "COMPLETED"
        ? await getFalRequestResult(job.modelId, job.requestId)
        : undefined;
    observation = normalizeProviderObservation(status, result);
  }
  const { data: saved, error: saveError } = await db.rpc("record_nexus_provider_observation", {
    p_workspace: job.workspaceId,
    p_actor: job.actorId,
    p_graph: job.graphId,
    p_node: job.nodeId,
    p_request: job.requestId,
    p_observation: observation,
  });
  if (saveError) throw new Error("Provider observation not recorded");
  return saved === true;
}
