import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  APIFY_SEARCH_ACTOR,
  extractResearchEvidence,
  researchEvidenceSchema,
  researchPurposeSchema,
  researchQuerySchema,
} from "@/domain/apify-research";
import { getHqBinding } from "./trinity-growth.server";

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const runSchema = z.object({
  data: z.object({
    id: identifier,
    status: z.string(),
    defaultDatasetId: identifier,
    usageTotalUsd: z.number().nonnegative().optional(),
  }),
});
export function apifySettings() {
  const ceiling = Number(process.env["TRINITY_APIFY_MAX_RUN_CENTS"]);
  return {
    configured: Boolean(process.env["APIFY_API_TOKEN"]),
    enabled:
      process.env["TRINITY_ENABLE_PAID_RESEARCH"] === "true" &&
      process.env["TRINITY_APIFY_RESEARCH_ENABLED"] === "true",
    ceiling: Number.isSafeInteger(ceiling) && ceiling >= 1 && ceiling <= 100 ? ceiling : null,
    workspace: process.env["TRINITY_SOCIAL_BILLING_WORKSPACE_ID"] ?? "",
    owner: process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ?? "",
  };
}
async function apify(path: string, init: RequestInit = {}) {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("Missing APIFY_API_TOKEN");
  const res = await fetch("https://api.apify.com/v2/" + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error("Apify HTTP " + res.status);
  const text = await res.text();
  if (text.length > 2_000_000) throw new Error("Apify response exceeds ingestion limit");
  return JSON.parse(text) as unknown;
}
export async function checkApifyConnection() {
  if (!apifySettings().configured)
    return { connected: false, message: "API token missing", checkedAt: new Date().toISOString() };
  try {
    await apify("users/me");
    await apify("acts/apify~google-search-scraper");
    return {
      connected: true,
      message: "Account and search Actor accessible. No paid run started.",
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return {
      connected: false,
      message: "Account or Actor authorization not verified",
      checkedAt: new Date().toISOString(),
    };
  }
}
async function authority(db: SupabaseClient, workspace: string, owner: string) {
  const cfg = apifySettings();
  if (
    workspace !== cfg.workspace ||
    owner !== cfg.owner ||
    !owner ||
    (await getHqBinding(db, workspace, owner)) !== "bound"
  )
    throw new Error("Designated private HQ required");
  return cfg;
}
export async function queueApifyResearch(input: {
  db: SupabaseClient;
  workspaceId: string;
  userId: string;
  query: string;
  purpose: string;
  limit: number;
  approvedCents: number;
}) {
  const cfg = await authority(input.db, input.workspaceId, input.userId);
  if (!cfg.enabled || !cfg.configured || cfg.ceiling === null)
    throw new Error("Missing enabled Apify research configuration");
  const query = researchQuerySchema.parse(input.query);
  const purpose = researchPurposeSchema.parse(input.purpose);
  const limit = z.number().int().min(1).max(20).parse(input.limit);
  if (!Number.isSafeInteger(input.approvedCents) || input.approvedCents < cfg.ceiling)
    throw new Error("Approved research budget is below configured ceiling");
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([query.toLowerCase(), purpose, limit])),
    ),
  );
  const fingerprint = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const existing = await input.db
    .from("trinity_apify_research")
    .select("id,status,evidence")
    .eq("workspace_id", input.workspaceId)
    .eq("fingerprint", fingerprint)
    .or(
      "status.in.(queued,submitting,running,uncertain),and(status.eq.succeeded,updated_at.gte." +
        new Date(Date.now() - 86400000).toISOString() +
        ")",
    )
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing.error) throw new Error("Research ledger unavailable");
  if (existing.data)
    return {
      id: String(existing.data.id),
      status: String(existing.data.status),
      evidence: researchEvidenceSchema.parse(existing.data.evidence),
    };
  const saved = await input.db
    .from("trinity_apify_research")
    .insert({
      workspace_id: input.workspaceId,
      owner_id: input.userId,
      query,
      purpose,
      result_limit: limit,
      ceiling_cents: cfg.ceiling,
      fingerprint,
    })
    .select("id,status")
    .single();
  if (saved.error || !saved.data) throw new Error("Research queue unavailable or already claimed");
  return { id: String(saved.data.id), status: String(saved.data.status), evidence: [] };
}
export async function listApifyResearch(db: SupabaseClient, workspace: string, owner: string) {
  const cfg = await authority(db, workspace, owner);
  const result = await db
    .from("trinity_apify_research")
    .select("id,query,purpose,status,ceiling_cents,cost_cents,evidence,note,created_at")
    .eq("workspace_id", workspace)
    .eq("owner_id", owner)
    .order("created_at", { ascending: false })
    .limit(15);
  if (result.error) throw new Error("Research schema not deployed");
  return {
    configured: cfg.configured,
    enabled: cfg.enabled,
    ceiling: cfg.ceiling,
    actor: APIFY_SEARCH_ACTOR,
    jobs: (result.data ?? []).map((row) => ({
      id: String(row.id),
      query: String(row.query),
      purpose: String(row.purpose),
      status: String(row.status),
      ceiling: Number(row.ceiling_cents),
      cost: row.cost_cents === null ? null : Number(row.cost_cents),
      note: String(row.note ?? ""),
      evidence: researchEvidenceSchema.parse(row.evidence),
      createdAt: String(row.created_at),
    })),
  };
}
export async function runApifyResearchTick(db: SupabaseClient) {
  const cfg = apifySettings();
  if (!cfg.enabled || !cfg.configured || cfg.ceiling === null || !cfg.workspace || !cfg.owner)
    return false;
  await authority(db, cfg.workspace, cfg.owner);
  const sync = await db.rpc("sync_apify_nexus", { p_workspace: cfg.workspace, p_owner: cfg.owner });
  if (sync.error) throw new Error("Research graph reconciliation unavailable");
  const current = await db
    .from("trinity_apify_research")
    .select("id,run_id,dataset_id,result_limit,ceiling_cents")
    .eq("workspace_id", cfg.workspace)
    .eq("owner_id", cfg.owner)
    .eq("status", "running")
    .order("updated_at")
    .limit(1)
    .maybeSingle();
  if (current.error) throw new Error("Research polling unavailable");
  if (current.data) {
    const row = current.data;
    const run = runSchema.parse(await apify("actor-runs/" + identifier.parse(row.run_id))).data;
    if (run.id !== row.run_id || run.defaultDatasetId !== row.dataset_id)
      throw new Error("Research run identity mismatch");
    if (["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(run.status)) {
      const success = run.status === "SUCCEEDED";
      const evidence = success
        ? extractResearchEvidence(
            await apify(
              "datasets/" + run.defaultDatasetId + "/items?format=json&clean=true&limit=3",
            ),
            Number(row.result_limit),
          )
        : [];
      const cost =
        run.usageTotalUsd === undefined
          ? Number(row.ceiling_cents)
          : Math.ceil(run.usageTotalUsd * 100);
      const finish = await db.rpc("finish_apify_research", {
        p_workspace: cfg.workspace,
        p_job: row.id,
        p_run: run.id,
        p_success: success,
        p_evidence: evidence,
        p_cost: cost,
      });
      if (finish.error || finish.data !== true)
        throw new Error("Research settlement requires reconciliation");
      return true;
    }
    const touched = await db
      .from("trinity_apify_research")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("workspace_id", cfg.workspace)
      .eq("status", "running");
    if (touched.error) throw new Error("Research heartbeat unavailable");
    return true;
  }
  const claim = await db.rpc("claim_apify_research", {
    p_workspace: cfg.workspace,
    p_owner: cfg.owner,
    p_ceiling: cfg.ceiling,
  });
  if (claim.error) throw new Error("Research claim unavailable");
  if (!claim.data) return false;
  const job = z
    .object({
      id: z.string().uuid(),
      query: researchQuerySchema,
      ceiling_cents: z.number().int().positive(),
    })
    .parse(claim.data);
  try {
    const run = runSchema.parse(
      await apify(
        "acts/apify~google-search-scraper/runs?timeout=120&maxItems=1&maxTotalChargeUsd=" +
          (job.ceiling_cents / 100).toFixed(2),
        { method: "POST", body: JSON.stringify({ queries: job.query, maxPagesPerQuery: 1 }) },
      ),
    ).data;
    const saved = await db
      .from("trinity_apify_research")
      .update({
        status: "running",
        run_id: run.id,
        dataset_id: run.defaultDatasetId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("workspace_id", cfg.workspace)
      .eq("status", "submitting")
      .select("id")
      .maybeSingle();
    if (saved.error || !saved.data) throw new Error("Run identity not committed");
  } catch {
    await db
      .from("trinity_apify_research")
      .update({
        status: "uncertain",
        note: "Submission outcome uncertain; reconcile in Apify. Budget retained.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("workspace_id", cfg.workspace)
      .eq("status", "submitting");
    throw new Error("Apify submission requires reconciliation");
  }
  return true;
}
