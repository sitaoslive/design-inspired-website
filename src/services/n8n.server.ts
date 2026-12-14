import type { SupabaseClient } from "@supabase/supabase-js";
import { signHmac } from "@/lib/hmac";
import { logEvent } from "@/lib/logger";

export type N8nJobKind =
  | "research.run"
  | "prospect.score"
  | "demo.generate"
  | "message.draft"
  | "onboarding.start"
  | "engine.monthly"
  | "payments.reconcile";

export interface DispatchJobInput {
  db: SupabaseClient;
  workspaceId: string;
  kind: N8nJobKind;
  idempotencyKey: string;
  input: Record<string, unknown>;
  attempts?: number;
}

export async function dispatchN8nJob(params: DispatchJobInput): Promise<{
  jobId: string;
  dispatched: boolean;
  reason?: string;
}> {
  const baseUrl = process.env["N8N_BASE_URL"]?.replace(/\/+$/, "");
  const secret = process.env["N8N_HMAC_SECRET"];
  if (!baseUrl || !secret) return { jobId: "", dispatched: false, reason: "n8n_not_configured" };
  let target: URL;
  try {
    target = new URL(baseUrl);
  } catch {
    return { jobId: "", dispatched: false, reason: "n8n_base_url_invalid" };
  }
  if (target.protocol !== "https:" && target.hostname !== "localhost") {
    return { jobId: "", dispatched: false, reason: "n8n_https_required" };
  }

  const { data: existing, error: existingError } = await params.db
    .from("jobs")
    .select("id,workspace_id,kind,status")
    .eq("idempotency_key", params.idempotencyKey)
    .maybeSingle();
  if (existingError) throw new Error("Could not verify N8N job idempotency");
  if (existing) {
    if (
      String(existing.workspace_id) !== params.workspaceId ||
      String(existing.kind) !== params.kind
    ) {
      throw new Error("n8n_idempotency_conflict");
    }
    if (existing.status === "succeeded" || existing.status === "running") {
      return { jobId: String(existing.id), dispatched: true, reason: "existing_job" };
    }
    if (existing.status === "failed") {
      return { jobId: String(existing.id), dispatched: false, reason: "existing_job_failed" };
    }
  }

  let jobId = existing ? String(existing.id) : "";
  if (!existing) {
    const { data: job, error: insertErr } = await params.db
      .from("jobs")
      .insert({
        workspace_id: params.workspaceId,
        kind: params.kind,
        status: "queued",
        idempotency_key: params.idempotencyKey,
        input: params.input,
        attempts: params.attempts ?? 0,
      })
      .select("id")
      .single();
    if (insertErr || !job) throw new Error(`job_insert_failed: ${insertErr?.message ?? "unknown"}`);
    jobId = String(job.id);
  }

  const payload = JSON.stringify({
    job_id: jobId,
    workspace_id: params.workspaceId,
    kind: params.kind,
    idempotency_key: params.idempotencyKey,
    input: params.input,
  });
  const signature = await signHmac(payload, secret);
  const startedAt = new Date().toISOString();
  try {
    const res = await fetch(`${baseUrl}/webhook/v1/${params.kind}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-trinity-signature": signature },
      body: payload,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      await params.db
        .from("jobs")
        .update({
          status: "failed",
          last_error: `n8n_http_${res.status}`,
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("status", "queued");
      logEvent("warn", "n8n_dispatch_failed", {
        job_id: jobId,
        workspace_id: params.workspaceId,
        status: res.status,
      });
      return { jobId, dispatched: false, reason: `http_${res.status}` };
    }
    const { error: updateError } = await params.db
      .from("jobs")
      .update({
        status: "running",
        started_at: startedAt,
        last_error: null,
      })
      .eq("id", jobId)
      .eq("status", "queued");
    if (updateError) throw new Error("n8n_job_state_update_failed");
    return { jobId, dispatched: true };
  } catch (err) {
    // The remote workflow may have accepted the request before a timeout. Keep
    // the job recoverable as running; never blindly replay a non-idempotent webhook.
    await params.db
      .from("jobs")
      .update({
        status: "running",
        started_at: startedAt,
        last_error: "dispatch_outcome_uncertain",
      })
      .eq("id", jobId)
      .eq("status", "queued");
    logEvent("error", "n8n_dispatch_uncertain", {
      job_id: jobId,
      workspace_id: params.workspaceId,
      error: err instanceof Error ? err.message : "network_error",
    });
    return { jobId, dispatched: true, reason: "dispatch_outcome_uncertain" };
  }
}

export async function markStuckJobsFailed(
  db: SupabaseClient,
  workspaceId: string,
): Promise<number> {
  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("jobs")
    .update({
      status: "failed",
      last_error: "job_timeout_15m",
      finished_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("status", "running")
    .lt("started_at", fifteenMinsAgo)
    .select("id");
  if (error || !data) return 0;
  return data.length;
}
