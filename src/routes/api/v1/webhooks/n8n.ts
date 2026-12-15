import { createFileRoute } from "@tanstack/react-router";
import { verifyHmac } from "@/lib/hmac";
import { readBoundedRequestText } from "@/lib/http.server";
import { n8nWebhookSchema } from "@/lib/console-schemas";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { logEvent, newRequestId } from "@/lib/logger";
import {
  appendConsoleEvent,
  claimWebhookReceipt,
  getConsoleAdminClient,
  releaseWebhookReceipt,
} from "@/services/supabase-console.server";
import { legacyN8nScope } from "@/services/legacy-n8n-scope.server";
import { sendTelegramAlert } from "@/services/telegram.server";

export const Route = createFileRoute("/api/v1/webhooks/n8n")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const ip = (request.headers.get("cf-connecting-ip")?.trim() || "unknown").slice(0, 64);
        const db = getConsoleAdminClient();
        const scope = await legacyN8nScope(db);
        if (!scope) {
          return Response.json({ error: { code: "n8n_disabled_or_unverified" } }, { status: 503 });
        }
        if (!(await checkRateLimitEdge(db, `n8n:${ip}`, 60)).allowed) {
          return Response.json(
            {
              error: { code: "rate_limited", message: "Too many requests", request_id: requestId },
            },
            { status: 429 },
          );
        }

        let raw: string;
        try {
          const body = await readBoundedRequestText(request, 1_048_576);
          if (body === null) {
            return Response.json(
              { error: { code: "payload_too_large", request_id: requestId } },
              { status: 413 },
            );
          }
          raw = body;
        } catch {
          return Response.json(
            { error: { code: "invalid_body", request_id: requestId } },
            { status: 400 },
          );
        }
        const secret = scope.secret;
        const sig = request.headers.get("x-trinity-signature");

        if (!(await verifyHmac(sig, raw, secret))) {
          return Response.json(
            {
              error: { code: "bad_signature", message: "Invalid signature", request_id: requestId },
            },
            { status: 401 },
          );
        }

        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          return Response.json(
            { error: { code: "invalid_json", message: "Malformed JSON", request_id: requestId } },
            { status: 400 },
          );
        }

        const parsed = n8nWebhookSchema.safeParse(json);
        if (!parsed.success) {
          return Response.json(
            {
              error: { code: "invalid_input", message: "Validation failed", request_id: requestId },
            },
            { status: 400 },
          );
        }

        const payload = parsed.data;

        let claimed = false;
        try {
          claimed = await claimWebhookReceipt(db, "n8n", payload.event_id);
        } catch (err) {
          logEvent("error", "n8n_db_unavailable", { request_id: requestId, error: String(err) });
          return Response.json(
            {
              error: {
                code: "dependency_down",
                message: "Database unavailable",
                request_id: requestId,
              },
            },
            { status: 503 },
          );
        }

        if (!claimed) {
          return Response.json({ ok: true, duplicate: true, request_id: requestId });
        }

        try {
          const { data: job, error: jobErr } = await db
            .from("jobs")
            .select("*")
            .eq("id", payload.job_id)
            .eq("workspace_id", scope.workspaceId)
            .maybeSingle();

          if (jobErr || !job) {
            await releaseWebhookReceipt(db, "n8n", payload.event_id);
            return Response.json(
              { error: { code: "job_not_found", message: "Unknown job", request_id: requestId } },
              { status: 404 },
            );
          }

          if (
            job.input?.source === "internal_acquisition" ||
            job.kind === "onboarding.start" ||
            job.kind === "engine.monthly"
          )
            throw new Error(
              "Paid delivery preparation is internal; external callbacks cannot complete it",
            );
          if (job.attempts !== payload.attempt)
            throw new Error("Stale or unexpected n8n attempt");
          if (job.status === payload.status)
            return Response.json({ ok: true, duplicate: true, request_id: requestId });
          if (job.status !== "running")
            throw new Error("Job is not running; reconcile before processing callback");
          const workspaceId = scope.workspaceId;
          const nowIso = new Date().toISOString();
          // Callback data is provider evidence, not proof of delivery, cost or asset ownership.
          // Do not promote a demo, send a message, or start another paid job here.
          const settled = await db
            .from("jobs")
            .update({
              status: payload.status,
              last_error: payload.status === "failed" ? "provider_failure_reconcile_before_retry" : null,
              output: {
                providerEvidence: payload.output ?? {},
                providerError: payload.error ?? null,
                requiresReview: true,
              },
              finished_at: nowIso,
            })
            .eq("id", payload.job_id)
            .eq("workspace_id", workspaceId)
            .eq("status", "running")
            .eq("attempts", payload.attempt)
            .select("id")
            .maybeSingle();
          if (settled.error || !settled.data)
            throw new Error("n8n outcome not durably confirmed");
          if (payload.status === "failed") {
            await sendTelegramAlert(
              "job.failed",
              `Job ${payload.job_id} (${String(job.kind)}) failed; reconcile before retrying.`,
              { workspaceId, requestId },
            );
          }
          await appendConsoleEvent(db, {
            workspaceId,
            actor: "n8n",
            entity: "job",
            entityId: payload.job_id,
            type: `job.${String(job.kind)}.provider_reported_${payload.status}`,
            payload: { attempt: payload.attempt, requiresReview: true },
          });
          return Response.json({ ok: true, request_id: requestId });
        } catch (err) {
          await releaseWebhookReceipt(db, "n8n", payload.event_id);
          logEvent("error", "n8n_webhook_failed", {
            request_id: requestId,
            job_id: payload.job_id,
            error: err instanceof Error ? err.message : "unknown",
          });
          return Response.json(
            {
              error: {
                code: "processing_failed",
                message: "Processing error",
                request_id: requestId,
              },
            },
            { status: 500 },
          );
        }
      },
    },
  },
});
