import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { verifyStripeWebhookSignature } from "@/services/stripe.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { readBoundedRequestText } from "@/lib/http.server";
import { logEvent, newRequestId } from "@/lib/logger";
const eventSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  created: z.number().int().positive(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
export const Route = createFileRoute("/api/v1/webhooks/stripe")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const db = getConsoleAdminClient();
        if (
          !(
            await checkRateLimitEdge(
              db,
              "stripe:" + (request.headers.get("cf-connecting-ip") ?? "unknown"),
              60,
            )
          ).allowed
        )
          return Response.json(
            { error: { code: "rate_limited", request_id: requestId } },
            { status: 429 },
          );
        let raw: string;
        try {
          const body = await readBoundedRequestText(request, 1_048_576);
          if (body === null)
            return Response.json(
              { error: { code: "payload_too_large", request_id: requestId } },
              { status: 413 },
            );
          raw = body;
        } catch {
          return Response.json(
            { error: { code: "invalid_body", request_id: requestId } },
            { status: 400 },
          );
        }
        if (
          !(await verifyStripeWebhookSignature(
            raw,
            request.headers.get("stripe-signature"),
            process.env["STRIPE_WEBHOOK_SECRET"] ?? "",
          ))
        )
          return Response.json(
            { error: { code: "bad_signature", request_id: requestId } },
            { status: 400 },
          );
        let event: z.infer<typeof eventSchema>;
        try {
          event = eventSchema.parse(JSON.parse(raw));
        } catch {
          return Response.json(
            { error: { code: "invalid_event", request_id: requestId } },
            { status: 400 },
          );
        }
        const metadata = z.record(z.string(), z.unknown()).safeParse(event.data.object["metadata"]);
        let quickId = metadata.success ? metadata.data["quick_order_id"] : undefined;
        if (
          !quickId &&
          event.type === "charge.refunded" &&
          typeof event.data.object["payment_intent"] === "string"
        ) {
          const linked = await db
            .from("quick_product_orders")
            .select("id")
            .eq("stripe_payment_intent_id", event.data.object["payment_intent"])
            .maybeSingle();
          if (linked.error && !["42P01", "PGRST205"].includes(linked.error.code ?? ""))
            return Response.json(
              { error: { code: "quick_refund_lookup_failed", request_id: requestId } },
              { status: 503 },
            );
          if (linked.data) quickId = linked.data.id;
        }
        if (typeof quickId === "string" && quickId) {
          const quick = await db.rpc("apply_quick_product_event", {
            p_event: event.id,
            p_kind: event.type,
            p_created: new Date(event.created * 1000).toISOString(),
            p_object: {
              ...event.data.object,
              metadata: { ...(metadata.success ? metadata.data : {}), quick_order_id: quickId },
            },
          });
          if (quick.error || !quick.data || quick.data.handled !== true)
            return Response.json(
              { error: { code: "quick_order_not_committed", request_id: requestId } },
              { status: 503 },
            );
          return Response.json({ ok: true, status: quick.data.status, request_id: requestId });
        }
        const { data, error } = await db.rpc("apply_trinity_stripe_event", {
          p_event: event.id,
          p_kind: event.type,
          p_created: new Date(event.created * 1000).toISOString(),
          p_object: event.data.object,
        });
        if (error || !data) {
          logEvent("error", "stripe_transaction_not_committed", {
            request_id: requestId,
            stripe_event: event.id,
            error_code: error?.code ?? "unknown",
          });
          return Response.json(
            { error: { code: "processing_failed", request_id: requestId } },
            { status: 503 },
          );
        }
        return Response.json({ ok: true, status: data.status, request_id: requestId });
      },
    },
  },
});
