import { createFileRoute } from "@tanstack/react-router";
import { verifyHmac } from "@/lib/hmac";
import { ghlWebhookSchema } from "@/lib/console-schemas";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { logEvent, newRequestId } from "@/lib/logger";
import {
  appendConsoleEvent,
  claimWebhookReceipt,
  getConsoleAdminClient,
  releaseWebhookReceipt,
} from "@/services/supabase-console.server";
import { sendTelegramAlert } from "@/services/telegram.server";
import { moveProspect, type ProspectStatus } from "@/domain/transitions";

export const Route = createFileRoute("/api/v1/webhooks/ghl")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const ip = request.headers.get("x-forwarded-for") ?? "unknown";
        const db = getConsoleAdminClient();
        if (!(await checkRateLimitEdge(db, `ghl:${ip}`, 60)).allowed) {
          return Response.json(
            { error: { code: "rate_limited", message: "Too many requests", request_id: requestId } },
            { status: 429 },
          );
        }

        const raw = await request.text();
        const secret = process.env["GHL_WEBHOOK_SECRET"] ?? "";
        const sig = request.headers.get("x-ghl-signature") ?? request.headers.get("x-trinity-signature");

        if (!(await verifyHmac(sig, raw, secret))) {
          return Response.json(
            { error: { code: "bad_signature", message: "Invalid signature", request_id: requestId } },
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
            { error: { code: "invalid_input", message: "Validation failed", request_id: requestId } },
            { status: 400 },
          );
        }

        const payload = parsed.data;

        let claimed = false;
        try {
          claimed = await claimWebhookReceipt(db, "ghl", payload.event_id);
        } catch {
          return Response.json(
            { error: { code: "dependency_down", message: "Database unavailable", request_id: requestId } },
            { status: 503 },
          );
        }

        if (!claimed) {
          return Response.json({ ok: true, duplicate: true, request_id: requestId });
        }

        try {
          const { data: channels } = await db
            .from("contact_channels")
            .select("prospect_id, workspace_id")
            .eq("kind", "email")
            .eq("value", payload.email);

          for (const ch of channels ?? []) {
            const workspaceId = String(ch.workspace_id);
            const prospectId = String(ch.prospect_id);

            if (payload.type === "inbound_reply") {
              const { data: p } = await db
                .from("prospects")
                .select("status, company_name")
                .eq("id", prospectId)
                .single();
              if (p) {
                const current: ProspectStatus = p.status;
                const next = moveProspect(current, "replied", { now: new Date() });
                await db.from("prospects").update({ status: next }).eq("id", prospectId);
                await db
                  .from("messages")
                  .update({ status: "cancelled" })
                  .eq("prospect_id", prospectId)
                  .in("status", ["draft", "approved"]);

                await appendConsoleEvent(db, {
                  workspaceId,
                  actor: "ghl",
                  entity: "prospect",
                  entityId: prospectId,
                  type: "prospect.replied",
                });

                await sendTelegramAlert(
                  "prospect.replied",
                  `Reply received from ${String(p.company_name)}. Respond within 1 hour!`,
                  { workspaceId, requestId },
                );
              }
            } else {
              const reason =
                payload.type === "bounce"
                  ? "bounce"
                  : payload.type === "complaint"
                    ? "complaint"
                    : "opt_out";
              await db.from("suppression_list").upsert({
                workspace_id: workspaceId,
                value: payload.email,
                reason,
              });
            }
          }

          return Response.json({ ok: true, request_id: requestId });
        } catch (err) {
          await releaseWebhookReceipt(db, "ghl", payload.event_id);
          logEvent("error", "ghl_webhook_failed", {
            request_id: requestId,
            error: err instanceof Error ? err.message : "unknown",
          });
          return Response.json(
            { error: { code: "processing_failed", message: "Processing error", request_id: requestId } },
            { status: 500 },
          );
        }
      },
    },
  },
});
