import {
  hqWorkerEnabled,
  projectReference,
  workerTickCompleted,
} from "@/domain/deployment-readiness";
import { getConsoleAdminClient } from "./supabase-console.server";

export const WORKER_NAMES = [
  "nexus",
  "contentSprint",
  "social",
  "instagramInsights",
  "channelSales",
  "contentAutopilot",
] as const;
export async function recordWorkerHealth(started: string, tasks: PromiseSettledResult<unknown>[]) {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) return false;
  const states = Object.fromEntries(
    WORKER_NAMES.map((name, index) => [
      name,
      workerTickCompleted(tasks[index]) ? "completed" : "attention",
    ]),
  );
  const saved = await getConsoleAdminClient().rpc("record_trinity_runtime_health", {
    p_owner: owner,
    p_started: started,
    p_states: states,
  });
  return !saved.error && saved.data === true;
}
export function runtimeProjectRef() {
  return projectReference(process.env["SUPABASE_URL"]);
}
export function workerSettings() {
  const masterEnabled = hqWorkerEnabled(
    process.env["TRINITY_DEPLOYMENT_ROLE"],
    process.env["TRINITY_NEXUS_WORKER_ENABLED"],
  );
  return [
    { name: "nexus", enabled: true },
    { name: "contentSprint", enabled: process.env["TRINITY_SPRINT_WORKER_ENABLED"] === "true" },
    { name: "social", enabled: process.env["TRINITY_SOCIAL_WORKER_ENABLED"] === "true" },
    {
      name: "instagramInsights",
      enabled: process.env["TRINITY_INSTAGRAM_INSIGHTS_ENABLED"] === "true",
    },
    {
      name: "channelSales",
      enabled:
        process.env["TRINITY_CHANNEL_DRAFT_WORKER_ENABLED"] === "true" ||
        (process.env["TRINITY_AUTO_REPLY_ENABLED"] === "true" &&
          process.env["TRINITY_META_REPLY_ENABLED"] === "true"),
    },
    {
      name: "contentAutopilot",
      enabled: process.env["TRINITY_CONTENT_AUTOPILOT_ENABLED"] === "true",
    },
  ].map((worker) => ({ ...worker, enabled: masterEnabled && worker.enabled }));
}
