import type { SupabaseClient } from "@supabase/supabase-js";
import { runApifyActor } from "./external-adapters.server";
import { readApifyRun } from "@/domain/apify-recovery";
import { redactSensitiveContext } from "@/domain/ai-router";

export interface IncrementalResearchResult {
  source: "existing_db" | "cache" | "apify";
  apifyRunTriggered: boolean;
  existingMatches: number;
  providerRunId?: string;
  message: string;
}

export function sanitizeUntrustedScrapedText(raw: string): string {
  const withoutScripts = raw.replace(/<script[\s\S]*?<\/script>/gi, "");
  return redactSensitiveContext(withoutScripts).slice(0, 4000);
}

export interface ResearchReuseCheck {
  reused: boolean;
  source: "existing_db" | "cache" | "miss";
  existingMatches: number;
  cacheFingerprint: string;
  message: string;
}

export async function findReusableResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<ResearchReuseCheck> {
  const { data: existing } = await params.db
    .from("prospects")
    .select("id")
    .eq("workspace_id", params.workspaceId)
    .eq("segment", params.segment)
    .limit(params.limit);

  const count = existing?.length ?? 0;
  const cacheFingerprint = `research:${params.segment}:${params.query.trim().toLowerCase()}:${(params.city ?? "").toLowerCase()}`;
  // A segment count alone cannot establish that this query or city was covered.
  if (count >= params.limit && !params.query.trim() && !params.city?.trim()) {
    return {
      reused: true,
      source: "existing_db",
      existingMatches: count,
      cacheFingerprint,
      message: `Skipped external research: ${count} matching ${params.segment} prospects already in database.`,
    };
  }

  const { data: cacheHit } = await params.db
    .from("ai_cache_metadata")
    .select("expires_at")
    .eq("workspace_id", params.workspaceId)
    .eq("fingerprint", cacheFingerprint)
    .maybeSingle();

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

/**
 * Checks existing prospects and research cache before spending Apify credits.
 */
export async function runIncrementalResearch(params: {
  db: SupabaseClient;
  workspaceId: string;
  segment: string;
  query: string;
  city?: string | undefined;
  limit: number;
}): Promise<IncrementalResearchResult> {
  const check = await findReusableResearch(params);
  if (check.reused) {
    return {
      source: check.source === "cache" ? "cache" : "existing_db",
      apifyRunTriggered: false,
      existingMatches: check.existingMatches,
      message: check.message,
    };
  }

  if (process.env["TRINITY_ENABLE_PAID_RESEARCH"] !== "true" || !process.env["APIFY_API_TOKEN"]) {
    return {
      source: "existing_db",
      apifyRunTriggered: false,
      existingMatches: check.existingMatches,
      message: "Paid research disabled or Apify not configured; external scrape skipped safely.",
    };
  }

  const submitted = await runApifyActor("apify/google-search-scraper", {
    queries: `${params.query}${params.city ? ` ${params.city}` : ""}`,
    maxPagesPerQuery: 1,
    resultsPerPage: Math.min(20, params.limit),
  });

  const run = readApifyRun(submitted);
  // Submission alone is not cached as completed research.

  return {
    source: "apify",
    apifyRunTriggered: true,
    providerRunId: run.id,
    existingMatches: check.existingMatches,
    message:
      "Apify research submitted; dataset ingestion and billing confirmation are still required.",
  };
}
