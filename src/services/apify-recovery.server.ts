import { apifyRunObservation, readApifyRun } from "@/domain/apify-recovery";
import { getApifyDatasetItems, getApifyRunStatus } from "./external-adapters.server";

export async function checkApifyResearchResult(requestId: string) {
  const run = readApifyRun(await getApifyRunStatus(requestId), requestId);
  if (run.status !== "SUCCEEDED") return apifyRunObservation(run);
  if (!run.defaultDatasetId) throw new Error("Completed run missing dataset identity");
  const items = await getApifyDatasetItems(run.defaultDatasetId, { limit: 20 });
  return apifyRunObservation(run, items);
}
