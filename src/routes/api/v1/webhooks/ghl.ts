import { createFileRoute } from "@tanstack/react-router";
import { verifyHmac } from "@/lib/hmac";
import { readBoundedRequestText } from "@/lib/http.server";
import { ghlWebhookSchema } from "@/lib/console-schemas";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { logEvent, newRequestId } from "@/lib/logger";
import { getConsoleAdminClient } from "@/services/supabase-console.server";

export const Route = createFileRoute("/api/v1/webhooks/ghl")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const ip = (request.headers.get("cf-connecting-ip")?.trim() || "unknown").slice(0, 64);
        const db = getConsoleAdminClient();
        if (!(await checkRateLimitEdge(db, `ghl:${ip}`, 60)).allowed) {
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
        const secret = process.env["GHL_WEBHOOK_SECRET"] ?? "";
        const sig =
          request.headers.get("x-ghl-signature") ?? request.headers.get("x-trinity-signature");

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

        const parsed = ghlWebhookSchema.safeParse(json);
        if (!parsed.success) {
          return Response.json(
            {
              error: { code: "invalid_input", message: "Validation failed", request_id: requestId },
            },
            { status: 400 },
          );
        }

        const payload = parsed.data;

        const workspaceId = process.env["TRINITY_GHL_WORKSPACE_ID"];
        if (!workspaceId)
          return Response.json(
            { error: { code: "workspace_not_configured", request_id: requestId } },
            { status: 503 },
          );
        const { data, error } = await db.rpc("apply_ghl_contact_event", {
          p_workspace: workspaceId,
          p_event: payload.event_id,
          p_kind: payload.type,
          p_email: payload.email,
        });
        if (error || !data) {
          logEvent("error", "ghl_event_not_committed", {
            request_id: requestId,
            error_code: error?.code ?? "unknown",
          });
          return Response.json(
            { error: { code: "processing_failed", request_id: requestId } },
            { status: 503 },
          );
        }
        return Response.json({
          ok: true,
          duplicate: data.duplicate === true,
          request_id: requestId,
        });
      },
    },
  },
});
