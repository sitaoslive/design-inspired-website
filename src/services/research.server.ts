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
  runId?: string;
  datasetId?: string;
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

export function buildResearchCacheFingerprint(params: {
  segment: string;
  query: string;
  city?: string | undefined;
  countryCode?: string | undefined;
  limit: number;
}): string {
  const query = params.query.trim().toLowerCase().replace(/\s+/g, " ");
  const city = (params.city ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const country = (params.countryCode ?? "us").trim().toLowerCase();
  return `research:v2:${params.segment}:${country}:${city}:${params.limit}:${query}`.slice(0, 900);
}

export function isPublicResearchUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.port !== "" && parsed.port !== "443") ||
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".test") ||
    hostname.endsWith(".invalid") ||
    hostname.endsWith(".example") ||
    hostname.includes(":")
  )
    return null;

  const ipv4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number);
    if (octets.some((octet) => octet < 0 || octet > 255)) return null;
    const a = octets[0] ?? 0;
    const b = octets[1] ?? 0;
    const third = octets[2] ?? 0;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 203 && b === 0 && third === 113)
    )
      return null;
  }
  return parsed;
}

export function normalizeResearchRecord(row: JsonRecord) {
  const rawUrl = readText(row["url"] ?? row["link"] ?? row["website"] ?? row["resultUrl"], 2048);
  const parsed = isPublicResearchUrl(rawUrl);
  if (!parsed) return null;

  const sourceUrl = parsed.origin + parsed.pathname;
  const title = readText(row["title"] ?? row["name"] ?? row["companyName"], 240);
  const snippet = sanitizeUntrustedScrapedText(
    readText(row["description"] ?? row["snippet"] ?? row["text"] ?? row["summary"], 4000),
  );
  if (!title) return null;
  return {
    source_url: sourceUrl,
    domain: parsed.hostname.toLowerCase().replace(/^www\./, ""),
    company_name: title.split(/[|–—]/)[0]?.trim().slice(0, 200) || title,
    title,
    snippet,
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
  )
    output.push(row);
  return output;
}

/**
 * Reuse is keyed to the exact search fingerprint, never to a broad prospect count.
 * A different city, country, query or requested result limit is a different search.
 */
export async function findReusableResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  countryCode?: string | undefined;
  limit: number;
}): Promise<ResearchReuseCheck> {
  const cacheFingerprint = buildResearchCacheFingerprint(params);
  const [{ data: prospects, error: prospectError }, { data: activeRun, error: activeError }] =
    await Promise.all([
      params.db
        .from("prospects")
        .select("id")
        .eq("workspace_id", params.workspaceId)
        .eq("segment", params.segment)
        .limit(params.limit),
      params.db
        .from("research_runs")
        .select("provider_run_id,dataset_id,status")
        .eq("workspace_id", params.workspaceId)
        .eq("cache_fingerprint", cacheFingerprint)
        .in("status", ["queued", "running"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
  if (prospectError) throw new Error("Could not verify existing prospect coverage");
  if (activeError) throw new Error("Could not verify active research runs");
  const existingMatches = prospects?.length ?? 0;

  if (activeRun) {
    return {
      reused: true,
      source: "existing_db",
      existingMatches,
      cacheFingerprint,
      ...(typeof activeRun.provider_run_id === "string" &&
      !activeRun.provider_run_id.startsWith("pending_")
        ? { runId: activeRun.provider_run_id }
        : {}),
      ...(typeof activeRun.dataset_id === "string" ? { datasetId: activeRun.dataset_id } : {}),
      message: "An identical Apify research run is already active; reusing its saved run.",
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
      existingMatches,
      cacheFingerprint,
      message: "Skipped external research: fresh evidence for this exact search already exists.",
    };
  }

  return {
    reused: false,
    source: "miss",
    existingMatches,
    cacheFingerprint,
    message: "No fresh cached research found for this exact search.",
  };
}

/**
 * Starts a durable Apify run. A queued placeholder with a unique active fingerprint
 * is inserted before calling the paid provider, preventing duplicate concurrent runs.
 * A started run is never represented as completed research.
 */
export async function runIncrementalResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  requestedBy: string;
  segment: string;
  query: string;
  city?: string | undefined;
  countryCode?: string | undefined;
  limit: number;
}): Promise<IncrementalResearchResult> {
  const cleanQuery = params.query.trim().replace(/\s+/g, " ");
  if (!cleanQuery) throw new Error("Research query is required");
  const countryCode = (params.countryCode ?? "us").toLowerCase();
  if (!/^[a-z]{2}$/.test(countryCode)) throw new Error("Select a valid research country");
  const cacheFingerprint = buildResearchCacheFingerprint({
    ...params,
    query: cleanQuery,
    countryCode,
  });

  const reusable = await findReusableResearch({
    ...params,
    query: cleanQuery,
    countryCode,
  });
  if (reusable.reused) {
    return {
      source: reusable.source === "cache" ? "cache" : "existing_db",
      apifyRunTriggered: reusable.source === "existing_db",
      existingMatches: reusable.existingMatches,
      ...(reusable.runId ? { runId: reusable.runId } : {}),
      ...(reusable.datasetId ? { datasetId: reusable.datasetId } : {}),
      message: reusable.message,
    };
  }

  if (!process.env["APIFY_API_TOKEN"]) {
    return {
      source: "existing_db",
      apifyRunTriggered: false,
      existingMatches: reusable.existingMatches,
      message: "APIFY_API_TOKEN is not configured; external research was safely skipped.",
    };
  }

  const actorId = "apify/google-search-scraper";
  const placeholderId = "pending_" + crypto.randomUUID().replace(/-/g, "");
  const { data: placeholder, error: placeholderError } = await params.db
    .from("research_runs")
    .insert({
      workspace_id: params.workspaceId,
      requested_by: params.requestedBy,
      actor_id: actorId,
      provider_run_id: placeholderId,
      dataset_id: null,
      segment: params.segment,
      query: cleanQuery.slice(0, 500),
      city: params.city?.trim().slice(0, 160) || null,
      country_code: countryCode,
      status: "queued",
      cache_fingerprint: cacheFingerprint,
    })
    .select("id")
    .maybeSingle();

  if (placeholderError || !placeholder) {
    const active = await params.db
      .from("research_runs")
      .select("provider_run_id,dataset_id")
      .eq("workspace_id", params.workspaceId)
      .eq("cache_fingerprint", cacheFingerprint)
      .in("status", ["queued", "running"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (active.data && typeof active.data.provider_run_id === "string") {
      return {
        source: "existing_db",
        apifyRunTriggered: !active.data.provider_run_id.startsWith("pending_"),
        existingMatches: reusable.existingMatches,
        ...(active.data.provider_run_id.startsWith("pending_")
          ? {}
          : { runId: active.data.provider_run_id }),
        ...(typeof active.data.dataset_id === "string"
          ? { datasetId: active.data.dataset_id }
          : {}),
        message: "Another request already claimed this exact research search; reusing it.",
      };
    }
    throw new Error("Could not reserve a durable research run before provider dispatch");
  }

  try {
    const languageCode = ["co", "mx"].includes(countryCode) ? "es" : "en";
    const rawRun = await runApifyActor(actorId, {
      queries: `${cleanQuery}${params.city ? ` ${params.city.trim()}` : ""}`,
      countryCode,
      languageCode,
      maxPagesPerQuery: Math.max(1, Math.min(5, Math.ceil(params.limit / 10))),
    });
    const refs = readRunReferences(rawRun);
    if (!refs.runId) throw new Error("Apify returned no verifiable run ID");

    const { error: updateError } = await params.db
      .from("research_runs")
      .update({
        provider_run_id: refs.runId,
        dataset_id: refs.datasetId,
        status: "running",
      })
      .eq("id", placeholder.id)
      .eq("workspace_id", params.workspaceId);
    if (updateError)
      throw new Error("Apify run started but its tracking record could not be updated");

    return {
      source: "apify",
      apifyRunTriggered: true,
      existingMatches: reusable.existingMatches,
      runId: refs.runId,
      ...(refs.datasetId ? { datasetId: refs.datasetId } : {}),
      message:
        "Apify run started and durably recorded. Dataset ingestion and lead review remain pending.",
    };
  } catch (error) {
    await params.db
      .from("research_runs")
      .update({
        status: "failed",
        error_code: "apify_start_failed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", placeholder.id)
      .eq("workspace_id", params.workspaceId);
    throw error;
  }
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

  if (run.status === "succeeded") {
    return {
      status: "succeeded",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus: "SUCCEEDED",
    };
  }
  if (run.status === "failed") {
    return {
      status: "failed",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus: "FAILED",
    };
  }
  if (String(run.provider_run_id).startsWith("pending_")) {
    return {
      status: "running",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus: "STARTING",
    };
  }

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
    const { error: updateError } = await params.db
      .from("research_runs")
      .update({
        status: "failed",
        error_code: "apify_" + providerStatus.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);
    if (updateError) throw new Error("Provider failure could not be saved to research history");
    return {
      status: "failed",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus,
    };
  }

  if (providerStatus !== "SUCCEEDED" && providerStatus !== "COMPLETED") {
    const { error: updateError } = await params.db
      .from("research_runs")
      .update({
        status: "running",
        ...(datasetId ? { dataset_id: datasetId } : {}),
      })
      .eq("id", run.id);
    if (updateError) throw new Error("Research run status could not be updated");
    return {
      status: "running",
      recordsIngested: Number(run.records_ingested ?? 0),
      providerStatus,
    };
  }

  if (!datasetId) {
    const { error: updateError } = await params.db
      .from("research_runs")
      .update({
        status: "failed",
        error_code: "apify_dataset_id_missing",
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);
    if (updateError) throw new Error("Missing dataset could not be saved to research history");
    return { status: "failed", recordsIngested: 0, providerStatus };
  }

  const rawItems = await getApifyDatasetItems(datasetId, { limit: 500 });
  const rows = collectSearchRows(rawItems)
    .map(normalizeResearchRecord)
    .filter((item): item is NonNullable<typeof item> => item !== null);

  for (let offset = 0; offset < rows.length; offset += 50) {
    const batch = rows.slice(offset, offset + 50).map((row) => ({
      workspace_id: params.workspaceId,
      research_run_id: String(run.id),
      ...row,
    }));
    const { error: saveError } = await params.db
      .from("research_records")
      .upsert(batch, { onConflict: "workspace_id,source_url", ignoreDuplicates: true });
    if (saveError) throw new Error("Research dataset could not be persisted");
  }

  const { count, error: countError } = await params.db
    .from("research_records")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", params.workspaceId)
    .eq("research_run_id", run.id);
  if (countError) throw new Error("Research dataset ingestion count could not be verified");
  const recordsIngested = count ?? 0;

  const { error: finishError } = await params.db
    .from("research_runs")
    .update({
      status: "succeeded",
      dataset_id: datasetId,
      records_ingested: recordsIngested,
      completed_at: new Date().toISOString(),
      error_code: null,
    })
    .eq("id", run.id);
  if (finishError)
    throw new Error("Research run was ingested but completion could not be recorded");

  if (typeof run.cache_fingerprint === "string" && run.cache_fingerprint) {
    const { error: cacheError } = await params.db.from("ai_cache_metadata").upsert({
      workspace_id: params.workspaceId,
      fingerprint: run.cache_fingerprint,
      namespace: "research",
      model_id: "apify/google-search-scraper",
      provider: "apify",
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });
    if (cacheError) console.error("Research completed but its cache entry could not be saved");
  }

  return { status: "succeeded", recordsIngested, providerStatus };
}
