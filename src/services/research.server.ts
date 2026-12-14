import type { SupabaseClient } from "@supabase/supabase-js";
import { getApifyDatasetItems, getApifyRunStatus, runApifyActor } from "./external-adapters.server";
import { redactSensitiveContext } from "@/domain/ai-router";

export interface IncrementalResearchResult {
  source: "existing_db" | "cache" | "apify";
  apifyRunTriggered: boolean;
  existingMatches: number;
  message: string;
  runId?: string;
  datasetId?: string;
}

export interface ResearchReuseCheck {
  reused: boolean;
  source: "existing_db" | "cache" | "miss";
  existingMatches: number;
  cacheFingerprint: string;
  message: string;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function readText(value: unknown, max = 4000): string {
  return typeof value === "string" ? redactSensitiveContext(value).trim().slice(0, max) : "";
}

function readRunReferences(value: unknown): { runId: string | null; datasetId: string | null } {
  const outer = asRecord(value);
  const data = asRecord(outer["data"] ?? value);
  const runId = data["id"] ?? data["runId"] ?? outer["id"];
  const datasetId = data["defaultDatasetId"] ?? data["datasetId"] ?? outer["defaultDatasetId"];
  return {
    runId: typeof runId === "string" && /^[A-Za-z0-9_-]{4,120}$/.test(runId) ? runId : null,
    datasetId:
      typeof datasetId === "string" && /^[A-Za-z0-9_-]{4,120}$/.test(datasetId) ? datasetId : null,
  };
}

export function sanitizeUntrustedScrapedText(raw: string): string {
  const withoutScripts = raw.replace(new RegExp("<script[^>]*>.*?</script>", "gis"), "");
  return redactSensitiveContext(withoutScripts).slice(0, 4000);
}

/**
 * Shared reuse check for prospect acquisition workflows. This keeps the existing
 * console prospect flow compatible with the richer persisted Apify-run pipeline.
 */
export async function findReusableResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<ResearchReuseCheck> {
  const { data: existing, error: existingError } = await params.db
    .from("prospects")
    .select("id")
    .eq("workspace_id", params.workspaceId)
    .eq("segment", params.segment)
    .limit(params.limit);
  if (existingError) throw new Error("Could not verify existing prospect coverage");

  const count = existing?.length ?? 0;
  const cacheFingerprint = `research:${params.segment}:${params.query.trim().toLowerCase()}:${(params.city ?? "").toLowerCase()}`;
  if (count >= params.limit) {
    return {
      reused: true,
      source: "existing_db",
      existingMatches: count,
      cacheFingerprint,
      message: `Skipped external research: ${count} matching ${params.segment} prospects already in database.`,
    };
  }

  const { data: cacheHit, error: cacheError } = await params.db
    .from("ai_cache_metadata")
    .select("expires_at")
    .eq("workspace_id", params.workspaceId)
    .eq("fingerprint", cacheFingerprint)
    .maybeSingle();
  if (cacheError) throw new Error("Research cache unavailable");
  if (cacheHit && new Date(String(cacheHit.expires_at)).getTime() > Date.now()) {
    return {
      reused: true,
      source: "cache",
      existingMatches: count,
      cacheFingerprint,
      message: "Skipped external research: fresh 24h research cache entry exists.",
    };
  }

  return {
    reused: false,
    source: "miss",
    existingMatches: count,
    cacheFingerprint,
    message: "No fresh cached research found.",
  };
}

function collectSearchRows(value: unknown, output: JsonRecord[] = [], depth = 0): JsonRecord[] {
  if (depth > 4 || output.length >= 500) return output;
  if (Array.isArray(value)) {
    for (const item of value) collectSearchRows(item, output, depth + 1);
    return output;
  }
  const row = asRecord(value);
  const nestedKeys = ["organicResults", "results", "items", "organic_results"];
  let foundNested = false;
  for (const key of nestedKeys) {
    if (Array.isArray(row[key])) {
      foundNested = true;
      collectSearchRows(row[key], output, depth + 1);
    }
  }
  if (
    !foundNested &&
    ["url", "link", "website", "resultUrl"].some((key) => typeof row[key] === "string")
  ) {
    output.push(row);
  }
  return output;
}

function normalizeResearchRecord(row: JsonRecord) {
  const rawUrl = readText(row["url"] ?? row["link"] ?? row["website"] ?? row["resultUrl"], 2048);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.hostname === "localhost" ||
    parsed.hostname.endsWith(".local") ||
    parsed.hostname.startsWith("127.") ||
    parsed.hostname.startsWith("10.") ||
    parsed.hostname.startsWith("192.168.") ||
    parsed.hostname.startsWith("169.254.")
  )
    return null;
  const sourceUrl = parsed.origin + parsed.pathname;
  const title = readText(row["title"] ?? row["name"] ?? row["companyName"], 240);
  const snippet = sanitizeUntrustedScrapedText(
    readText(row["description"] ?? row["snippet"] ?? row["text"] ?? row["summary"], 4000),
  );
  if (!title) return null;
  return {
    source_url: sourceUrl,
    domain: parsed.hostname.toLowerCase().replace("www.", ""),
    company_name: title.split(/[|–—]/)[0]?.trim().slice(0, 200) || title,
    title,
    snippet,
  };
}

/**
 * Checks current prospect coverage and recent research before spending Apify credits.
 * A started actor run is persisted, but it is never mistaken for completed research.
 */
export async function runIncrementalResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  requestedBy: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<IncrementalResearchResult> {
  const { data: existing, error: existingError } = await params.db
    .from("prospects")
    .select("id, domain")
    .eq("workspace_id", params.workspaceId)
    .eq("segment", params.segment)
    .limit(params.limit);
  if (existingError) throw new Error("Could not verify existing prospect coverage");

  const count = existing?.length ?? 0;
  if (count >= params.limit) {
    return {
      source: "existing_db",
      apifyRunTriggered: false,
      existingMatches: count,
      message: `Skipped Apify run: ${count} matching ${params.segment} prospects already in the database.`,
    };
  }

  const cacheFingerprint = `research:${params.segment}:${params.query.trim().toLowerCase()}:${(params.city ?? "").toLowerCase()}`;
  const { data: activeRun, error: activeError } = await params.db
    .from("research_runs")
    .select("provider_run_id,dataset_id")
    .eq("workspace_id", params.workspaceId)
    .eq("cache_fingerprint", cacheFingerprint)
    .in("status", ["queued", "running"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (activeError) throw new Error("Could not verify active research runs");
  if (activeRun) {
    return {
      source: "apify",
      apifyRunTriggered: true,
      existingMatches: count,
      runId: String(activeRun.provider_run_id),
      ...(typeof activeRun.dataset_id === "string" ? { datasetId: activeRun.dataset_id } : {}),
      message: "An identical Apify research run is already active; reusing its provider run ID.",
    };
  }

  const { data: cacheHit, error: cacheError } = await params.db
    .from("ai_cache_metadata")
    .select("expires_at")
    .eq("workspace_id", params.workspaceId)
    .eq("fingerprint", cacheFingerprint)
    .maybeSingle();
  if (cacheError) throw new Error("Research cache unavailable");
  if (cacheHit && new Date(String(cacheHit.expires_at)).getTime() > Date.now()) {
    return {
      source: "cache",
      apifyRunTriggered: false,
      existingMatches: count,
      message: "Skipped Apify run: fresh research evidence is already available.",
    };
  }

  if (!process.env["APIFY_API_TOKEN"]) {
    return {
      source: "existing_db",
      apifyRunTriggered: false,
      existingMatches: count,
      message: "APIFY_API_TOKEN is not configured; external research was safely skipped.",
    };
  }

  const actorId = "apify/google-search-scraper";
  const rawRun = await runApifyActor(actorId, {
    queries: `${params.query}${params.city ? ` ${params.city}` : ""}`,
    maxPagesPerQuery: 1,
    resultsPerPage: Math.min(20, params.limit),
  });
  const refs = readRunReferences(rawRun);
  if (!refs.runId)
    throw new Error("Apify accepted no verifiable run ID; research was not marked complete");

  const { error: saveError } = await params.db.from("research_runs").insert({
    workspace_id: params.workspaceId,
    requested_by: params.requestedBy,
    actor_id: actorId,
    provider_run_id: refs.runId,
    dataset_id: refs.datasetId,
    segment: params.segment,
    query: params.query.slice(0, 500),
    city: params.city?.slice(0, 160) ?? null,
    status: "running",
    cache_fingerprint: cacheFingerprint,
  });
  if (saveError)
    throw new Error(
      "Apify run started but its tracking record could not be saved; reconcile the provider run before retrying",
    );

  return {
    source: "apify",
    apifyRunTriggered: true,
    existingMatches: count,
    runId: refs.runId,
    ...(refs.datasetId ? { datasetId: refs.datasetId } : {}),
    message: "Apify run started and recorded. Dataset ingestion and lead review remain pending.",
  };
}

export async function syncApifyResearchRun(params: {
  db: SupabaseClient;
  workspaceId: string;
  runId: string;
}): Promise<{
  status: "running" | "succeeded" | "failed" | "unknown";
  recordsIngested: number;
  providerStatus: string;
}> {
  const { data: run, error } = await params.db
    .from("research_runs")
    .select("id,provider_run_id,dataset_id,cache_fingerprint,status,records_ingested")
    .eq("workspace_id", params.workspaceId)
    .eq("provider_run_id", params.runId)
    .maybeSingle();
  if (error || !run) throw new Error("Research run unavailable");

  const rawStatus = asRecord(await getApifyRunStatus(params.runId));
  const runData = asRecord(rawStatus["data"] ?? rawStatus);
  const providerStatus =
    readText(runData["status"] ?? rawStatus["status"], 80).toUpperCase() || "UNKNOWN";
  const datasetIdValue = run.dataset_id ?? runData["defaultDatasetId"] ?? runData["datasetId"];
  const datasetId =
    typeof datasetIdValue === "string" && /^[A-Za-z0-9_-]{4,120}$/.test(datasetIdValue)
      ? datasetIdValue
      : null;

  if (["FAILED", "ABORTED", "TIMED-OUT", "TIMED_OUT"].includes(providerStatus)) {
    await params.db
      .from("research_runs")
      .update({
        status: "failed",
        error_code: "apify_" + providerStatus.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);
    return { status: "failed", recordsIngested: Number(run.records_ingested ?? 0), providerStatus };
  }

  if (providerStatus !== "SUCCEEDED" && providerStatus !== "COMPLETED") {
    await params.db
      .from("research_runs")
      .update({
        status: "running",
        ...(datasetId ? { dataset_id: datasetId } : {}),
      })
      .eq("id", run.id);
    return {
      status: "running",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus,
    };
  }

  if (!datasetId) {
    await params.db
      .from("research_runs")
      .update({
        status: "failed",
        error_code: "apify_dataset_id_missing",
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);
    return { status: "failed", recordsIngested: 0, providerStatus };
  }

  const rawItems = await getApifyDatasetItems(datasetId, { limit: 500 });
  const rows = collectSearchRows(rawItems)
    .map(normalizeResearchRecord)
    .filter((item): item is NonNullable<typeof item> => item !== null);
  let inserted = 0;
  for (let offset = 0; offset < rows.length; offset += 50) {
    const batch = rows.slice(offset, offset + 50).map((row) => ({
      workspace_id: params.workspaceId,
      research_run_id: String(run.id),
      ...row,
    }));
    const { data: saved, error: saveError } = await params.db
      .from("research_records")
      .upsert(batch, { onConflict: "workspace_id,source_url", ignoreDuplicates: true })
      .select("id");
    if (saveError) throw new Error("Research dataset could not be persisted");
    inserted += saved?.length ?? 0;
  }

  const { error: finishError } = await params.db
    .from("research_runs")
    .update({
      status: "succeeded",
      dataset_id: datasetId,
      records_ingested: inserted,
      completed_at: new Date().toISOString(),
      error_code: null,
    })
    .eq("id", run.id);
  if (finishError)
    throw new Error("Research run was ingested but completion could not be recorded");

  if (typeof run.cache_fingerprint === "string" && run.cache_fingerprint) {
    await params.db.from("ai_cache_metadata").upsert({
      workspace_id: params.workspaceId,
      fingerprint: run.cache_fingerprint,
      namespace: "research",
      model_id: "apify/google-search-scraper",
      provider: "apify",
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });
  }

  return { status: "succeeded", recordsIngested: inserted, providerStatus };
}
