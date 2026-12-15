import { createFileRoute } from "@tanstack/react-router";
import { verifyHmac } from "@/lib/hmac";
import { readBoundedRequestText } from "@/lib/http.server";
import { n8nWebhookSchema } from "@/lib/console-schemas";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { logEvent, newRequestId } from "@/lib/logger";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { legacyN8nScope } from "@/services/legacy-n8n-scope.server";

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

        // Hash the verified raw request, not an AI-generated or provider-declared identifier.
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
        const bodyHash = Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        const { data: outcome, error } = await db.rpc("settle_trinity_n8n_callback", {
          p_workspace: scope.workspaceId,
          p_job: payload.job_id,
          p_event: payload.event_id,
          p_attempt: payload.attempt,
          p_status: payload.status,
          p_output: payload.output ?? {},
          p_error: payload.error ?? null,
          p_body_hash: bodyHash,
        });
        if (error || (outcome !== "applied" && outcome !== "duplicate")) {
          logEvent("warn", "n8n_callback_not_settled", {
            request_id: requestId,
            job_id: payload.job_id,
            code: error?.code ?? "unexpected_outcome",
          });
          return Response.json(
            { error: { code: "callback_not_settled", request_id: requestId } },
            { status: 409 },
          );
        }
        return Response.json({
          ok: true,
          duplicate: outcome === "duplicate",
          request_id: requestId,
        });
      },
    },
  },
});
