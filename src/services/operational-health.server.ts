import { getConsoleAdminClient } from "./supabase-console.server";

export const WORKER_NAMES = [
  "nexus",
  "contentSprint",
  "social",
  "instagramInsights",
  "channelSales",
  "contentAutopilot",
] as const;
export function workerOutcomeOk(name: string, result: PromiseSettledResult<unknown> | undefined) {
  if (result?.status !== "fulfilled") return false;
  if (name === "nexus" && result.value && typeof result.value === "object") {
    for (const [key, value] of Object.entries(result.value)) {
      if (key.endsWith("Failed") && value === true) return false;
    }
  }
  return true;
}
export async function recordWorkerHealth(started: string, tasks: PromiseSettledResult<unknown>[]) {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) return false;
  const states = Object.fromEntries(
    WORKER_NAMES.map((name, index) => [
      name,
      workerOutcomeOk(name, tasks[index]) ? "completed" : "attention",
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
  try {
    const url = new URL(process.env["SUPABASE_URL"] ?? "");
    const match = /^([a-z0-9]+)\.supabase\.co$/.exec(url.hostname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}
export function workerSettings() {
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
  ];
}
