import { createFileRoute } from "@tanstack/react-router";
import { verifyStripeWebhookSignature } from "@/services/stripe.server";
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
import { moveDeal, moveProspect, type DealStage, type ProspectStatus } from "@/domain/transitions";

export const Route = createFileRoute("/api/v1/webhooks/stripe")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const requestId = newRequestId();
        const ip = request.headers.get("x-forwarded-for") ?? "unknown";
        const db = getConsoleAdminClient();
        if (!(await checkRateLimitEdge(db, `stripe:${ip}`, 60)).allowed) {
          return Response.json(
            { error: { code: "rate_limited", message: "Too many requests", request_id: requestId } },
            { status: 429 },
          );
        }

        const raw = await request.text();
        const secret = process.env["STRIPE_WEBHOOK_SECRET"] ?? "";
        const sig = request.headers.get("stripe-signature");

        if (!(await verifyStripeWebhookSignature(raw, sig, secret))) {
          return Response.json(
            { error: { code: "bad_signature", message: "Invalid signature", request_id: requestId } },
            { status: 400 },
          );
        }

        let event: {
          id?: string;
          type?: string;
          data?: { object?: Record<string, unknown> };
        };
        try {
          event = JSON.parse(raw);
        } catch {
          return Response.json(
            { error: { code: "invalid_json", message: "Malformed JSON", request_id: requestId } },
            { status: 400 },
          );
        }

        if (!event.id || !event.type || !event.data?.object) {
          return Response.json(
            { error: { code: "invalid_input", message: "Missing Stripe fields", request_id: requestId } },
            { status: 400 },
          );
        }

        let claimed = false;
        try {
          claimed = await claimWebhookReceipt(db, "stripe", event.id);
        } catch {
          return Response.json(
            { error: { code: "dependency_down", message: "Database unavailable", request_id: requestId } },
            { status: 503 },
          );
        }

        if (!claimed) {
          return Response.json({ ok: true, duplicate: true, request_id: requestId });
        }

        const obj = event.data.object;

        try {
          if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
            if (obj["payment_status"] !== "paid" || obj["currency"] !== "usd") {
              return Response.json({ ok: true, ignored: "unpaid_or_unsupported_currency", request_id: requestId });
            }
            const meta =
              typeof obj["metadata"] === "object" && obj["metadata"] !== null && !Array.isArray(obj["metadata"])
                ? Object.fromEntries(Object.entries(obj["metadata"]))
                : {};
            const workspaceId = typeof meta["workspace_id"] === "string" ? meta["workspace_id"] : "";
            const dealId = typeof meta["deal_id"] === "string" ? meta["deal_id"] : "";
            const offerCode = typeof meta["offer_code"] === "string" ? meta["offer_code"] : "";
            const customerDetails =
              typeof obj["customer_details"] === "object" &&
              obj["customer_details"] !== null &&
              !Array.isArray(obj["customer_details"])
                ? Object.fromEntries(Object.entries(obj["customer_details"]))
                : {};
            const email =
              typeof customerDetails["email"] === "string"
                ? customerDetails["email"].toLowerCase()
                : typeof obj["customer_email"] === "string"
                  ? obj["customer_email"].toLowerCase()
                  : "";
            const name =
              typeof customerDetails["name"] === "string" ? customerDetails["name"] : email || "Client";
            const paymentIntentId =
              typeof obj["payment_intent"] === "string" ? obj["payment_intent"] : null;
            const amountTotal = typeof obj["amount_total"] === "number" ? obj["amount_total"] : 0;

            if (workspaceId && offerCode && email) {
              const { data: deal } = dealId
                ? await db.from("deals").select("prospect_id, stage").eq("id", dealId).eq("workspace_id", workspaceId).maybeSingle()
                : { data: null };

              if (dealId && !deal) throw new Error("Checkout deal does not belong to workspace");
              const { data: client, error: clientError } = await db
                .from("clients")
                .upsert(
                  {
                    workspace_id: workspaceId,
                    prospect_id: deal?.prospect_id ?? null,
                    name,
                    email,
                    stripe_customer_id:
                      typeof obj["customer"] === "string" ? obj["customer"] : null,
                  },
                  { onConflict: "workspace_id,email" },
                )
                .select("id")
                .single();

              if (clientError || !client) throw new Error("Could not persist payment customer");
              if (client) {
                const clientId = String(client.id);
                await db.from("payments").insert({
                  workspace_id: workspaceId,
                  client_id: clientId,
                  deal_id: dealId || null,
                  offer_code: offerCode,
                  stripe_payment_intent_id: paymentIntentId ?? `cs_${String(obj["id"])}`,
                  amount_usd_cents: amountTotal,
                  paid_at: new Date().toISOString(),
                });

                if (deal && dealId) {
                  const nextDeal: DealStage = moveDeal(deal.stage, "won");
                  await db
                    .from("deals")
                    .update({ stage: nextDeal, won_at: new Date().toISOString() })
                    .eq("id", dealId);

                  const { data: p } = await db
                    .from("prospects")
                    .select("status")
                    .eq("id", String(deal.prospect_id))
                    .single();
                  if (p) {
                    const nextProspect: ProspectStatus = moveProspect(p.status, "won", {
                      now: new Date(),
                    });
                    await db
                      .from("prospects")
                      .update({ status: nextProspect })
                      .eq("id", String(deal.prospect_id));
                  }
                }

                const { data: offer } = await db
                  .from("offers")
                  .select("revision_rounds")
                  .eq("code", offerCode)
                  .maybeSingle();

                const { data: project } = await db
                  .from("projects")
                  .insert({
                    workspace_id: workspaceId,
                    client_id: clientId,
                    deal_id: dealId || null,
                    offer_code: offerCode,
                    revision_rounds_included: Number(offer?.revision_rounds ?? 1),
                  })
                  .select("id")
                  .single();

                if (project) {
                  await dispatchN8nJob({
                    db,
                    workspaceId,
                    kind: "onboarding.start",
                    idempotencyKey: `onboarding:${String(project.id)}`,
                    input: { project_id: String(project.id) },
                  });
                }

                await appendConsoleEvent(db, {
                  workspaceId,
                  actor: "stripe",
                  entity: "deal",
                  entityId: dealId || null,
                  type: "deal.won",
                  payload: { offer_code: offerCode, amount_usd_cents: amountTotal },
                });

                await sendTelegramAlert(
                  "payment.received",
                  `Payment received: $${(amountTotal / 100).toFixed(2)} for ${offerCode}.`,
                  { workspaceId, requestId },
                );
              }
            }
          } else if (event.type === "invoice.paid") {
            if (obj["currency"] !== "usd") return Response.json({ ok: true, ignored: "unsupported_currency", request_id: requestId });
            const subId = typeof obj["subscription"] === "string" ? obj["subscription"] : null;
            const invoiceId = typeof obj["id"] === "string" ? obj["id"] : null;
            const amountPaid = typeof obj["amount_paid"] === "number" ? obj["amount_paid"] : 0;

            if (subId && invoiceId) {
              const { data: sub } = await db
                .from("subscriptions")
                .select("id, workspace_id, client_id, offer_code")
                .eq("stripe_subscription_id", subId)
                .maybeSingle();

              if (sub) {
                const wsId = String(sub.workspace_id);
                await db.from("payments").insert({
                  workspace_id: wsId,
                  client_id: String(sub.client_id),
                  subscription_id: String(sub.id),
                  offer_code: String(sub.offer_code),
                  stripe_invoice_id: invoiceId,
                  amount_usd_cents: amountPaid,
                  paid_at: new Date().toISOString(),
                });

                if (sub.offer_code === "creative_engine") {
                  const { data: proj } = await db
                    .from("projects")
                    .select("id")
                    .eq("subscription_id", String(sub.id))
                    .maybeSingle();
                  if (proj) {
                    await dispatchN8nJob({
                      db,
                      workspaceId: wsId,
                      kind: "engine.monthly",
                      idempotencyKey: `engine:${invoiceId}`,
                      input: {
                        project_id: String(proj.id),
                        period: new Date().toISOString().slice(0, 7),
                      },
                    });
                  }
                }
              }
            }
          } else if (
            event.type === "customer.subscription.updated" ||
            event.type === "customer.subscription.deleted"
          ) {
            const subId = typeof obj["id"] === "string" ? obj["id"] : null;
            const status = typeof obj["status"] === "string" ? obj["status"] : null;
            const periodEnd =
              typeof obj["current_period_end"] === "number"
                ? new Date(obj["current_period_end"] * 1000).toISOString()
                : null;

            if (subId && status) {
              const { data: sub } = await db
                .from("subscriptions")
                .update({
                  status,
                  ...(periodEnd ? { current_period_end: periodEnd } : {}),
                })
                .eq("stripe_subscription_id", subId)
                .select("workspace_id, offer_code")
                .maybeSingle();

              if (sub && (status === "past_due" || status === "canceled")) {
                await sendTelegramAlert(
                  "subscription.past_due",
                  `Subscription ${subId} (${String(sub.offer_code)}) moved to ${status}.`,
                  { workspaceId: String(sub.workspace_id), requestId },
                );
              }
            }
          } else if (event.type === "charge.refunded") {
            const paymentIntentId =
              typeof obj["payment_intent"] === "string" ? obj["payment_intent"] : null;
            const amountRefunded =
              typeof obj["amount_refunded"] === "number" ? obj["amount_refunded"] : 0;
            if (paymentIntentId && amountRefunded > 0) {
              await db
                .from("payments")
                .update({ refunded_usd_cents: amountRefunded })
                .eq("stripe_payment_intent_id", paymentIntentId);
            }
          }

          return Response.json({ ok: true, request_id: requestId });
        } catch (err) {
          await releaseWebhookReceipt(db, "stripe", event.id);
          logEvent("error", "stripe_webhook_failed", {
            request_id: requestId,
            stripe_event: event.id,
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
