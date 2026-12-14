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
import { dispatchN8nJob } from "@/services/n8n.server";
import { sendTelegramAlert } from "@/services/telegram.server";
import { moveDemo, moveProspect, type ProspectStatus } from "@/domain/transitions";

export const Route = createFileRoute("/api/v1/webhooks/n8n")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const ip = (request.headers.get("cf-connecting-ip")?.trim() || "unknown").slice(0, 64);
        const db = getConsoleAdminClient();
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
        const secret = process.env["N8N_HMAC_SECRET"] ?? "";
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
          if (job.status === "succeeded")
            return Response.json({ ok: true, duplicate: true, request_id: requestId });
          if (job.status !== "running")
            throw new Error("Job is not running; reconcile before processing callback");
          const workspaceId = String(job.workspace_id);
          const nowIso = new Date().toISOString();

          if (payload.status === "failed") {
            await db
              .from("jobs")
              .update({
                status: "failed",
                attempts: payload.attempt,
                last_error: payload.error ?? "n8n_failed",
                finished_at: nowIso,
              })
              .eq("id", payload.job_id);

            if (payload.attempt < 3) {
              await dispatchN8nJob({
                db,
                workspaceId,
                kind: job.kind,
                idempotencyKey: `${String(job.idempotency_key)}:retry${payload.attempt + 1}`,
                input:
                  typeof job.input === "object" && job.input !== null && !Array.isArray(job.input)
                    ? Object.fromEntries(Object.entries(job.input))
                    : {},
                attempts: payload.attempt,
              });
            } else {
              await sendTelegramAlert(
                "job.failed",
                `Job ${payload.job_id} (${String(job.kind)}) failed after ${payload.attempt} attempts.`,
                { workspaceId, requestId },
              );
            }
          } else {
            await db
              .from("jobs")
              .update({
                status: "succeeded",
                attempts: payload.attempt,
                output: payload.output ?? {},
                finished_at: nowIso,
              })
              .eq("id", payload.job_id);

            const output = payload.output ?? {};
            const demoId = typeof output["demo_id"] === "string" ? output["demo_id"] : null;
            const prospectId =
              typeof job.input === "object" &&
              job.input !== null &&
              "prospect_id" in job.input &&
              typeof job.input.prospect_id === "string"
                ? job.input.prospect_id
                : null;

            if (job.kind === "demo.generate" && demoId && prospectId) {
              const storagePath =
                typeof output["storage_path"] === "string" ? output["storage_path"] : null;
              await db
                .from("demos")
                .update({
                  status: moveDemo("generating", "ready"),
                  storage_path: storagePath,
                  quality_score:
                    typeof output["quality_score"] === "number" ? output["quality_score"] : null,
                  cost_usd_cents:
                    typeof output["cost_usd_cents"] === "number" ? output["cost_usd_cents"] : 0,
                })
                .eq("id", demoId);

              const { data: p } = await db
                .from("prospects")
                .select("status")
                .eq("id", prospectId)
                .single();
              if (p) {
                const current: ProspectStatus = p.status;
                const next = moveProspect(current, "demo_ready", { now: new Date() });
                await db.from("prospects").update({ status: next }).eq("id", prospectId);
              }

              await dispatchN8nJob({
                db,
                workspaceId,
                kind: "message.draft",
                idempotencyKey: `message.draft:${demoId}:step0`,
                input: { prospect_id: prospectId, demo_id: demoId, sequence_step: 0 },
              });
            }

            await appendConsoleEvent(db, {
              workspaceId,
              actor: "n8n",
              entity: "job",
              entityId: payload.job_id,
              type: `job.${String(job.kind)}.succeeded`,
              payload: { attempt: payload.attempt },
            });
          }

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
