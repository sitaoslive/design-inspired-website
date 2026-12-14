import { z } from "zod";
import { redactSensitiveContext } from "@/domain/ai-router";

const id = z.string().regex(/^[A-Za-z0-9]{1,100}$/);
const runSchema = z.object({
  data: z.object({
    id,
    status: z.string(),
    defaultDatasetId: id.optional(),
  }),
});

export function readApifyRun(raw: unknown, expectedId?: string) {
  const run = runSchema.parse(raw).data;
  if (expectedId && run.id !== expectedId) throw new Error("Apify run identity mismatch");
  return run;
}

function publicSource(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (
      !url.hostname.includes(".") ||
      /^(?:\d+\.|localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(url.hostname)
    )
      return null;
    url.search = "";
    url.hash = "";
    return url.href.slice(0, 500);
  } catch {
    return null;
  }
}

const itemSchema = z.object({
  title: z.string().optional(),
  url: z.string().optional(),
  description: z.string().optional(),
});

export function summarizeApifyDataset(items: unknown[]) {
  const seen = new Set<string>();
  const sources: { title: string; url: string; excerpt: string }[] = [];
  for (const item of items.slice(0, 20)) {
    const group = z.object({ organicResults: z.array(z.unknown()) }).safeParse(item);
    const candidates = group.success ? group.data.organicResults.slice(0, 20) : [item];
    for (const candidate of candidates) {
      const parsed = itemSchema.safeParse(candidate);
      if (!parsed.success || !parsed.data.url || !parsed.data.title) continue;
      const url = publicSource(parsed.data.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const title = redactSensitiveContext(parsed.data.title).slice(0, 140);
      const excerpt = redactSensitiveContext(parsed.data.description ?? "").slice(0, 240);
      sources.push({ title, url, excerpt });
      if (sources.length === 5) return sources;
    }
  }
  return sources;
}

export function apifyRunObservation(run: ReturnType<typeof readApifyRun>, items?: unknown[]) {
  const providerStatus = run.status.toUpperCase();
  const failed = ["FAILED", "ABORTED", "TIMED-OUT"].includes(providerStatus);
  const completed = providerStatus === "SUCCEEDED" && Array.isArray(items);
  const sources = completed ? summarizeApifyDataset(items) : [];
  return {
    state: failed
      ? "provider_failed"
      : completed
        ? "result_available"
        : ["READY", "RUNNING", "ABORTING", "TIMING-OUT"].includes(providerStatus)
          ? "pending"
          : "unknown",
    providerStatus,
    resultUrl: completed ? "https://console.apify.com/view/runs/" + run.id : null,
    researchSummary: completed
      ? "Untrusted search evidence (not verified leads): " + JSON.stringify(sources)
      : null,
  };
}
