# API Integration Audit — Trinity AI

**Scope:** Verification of all 9+ external integrations in `src/services/` and `src/routes/api/v1/webhooks/`.

| Integration | Classification | Evidence & What Remains |
| :--- | :--- | :--- |
| **Supabase** | **Partially operational** | Customer `plans` & `plan_selections` work with `.env` keys. Console (`0001_core.sql`, `0002_guardrails.sql`, `0003_customer_app_and_analytics.sql`), Storage buckets (`demos`, `deliverables`), and `SUPABASE_SERVICE_ROLE_KEY` are not yet applied/configured. |
| **Claude / AI Gateway** | **Partially operational** | `@lovable.dev/ai-gateway` is wired in `plan.server.ts` and `model-router.server.ts`. Requires `LOVABLE_API_KEY` in runtime; Anthropic direct key (`ANTHROPIC_API_KEY`) only needed if n8n calls Claude outside gateway. |
| **Stripe** | **Requires credentials & configuration** | REST adapter (`stripe.server.ts`) and webhook (`/api/v1/webhooks/stripe`) handle `checkout.session.completed`, `invoice.paid`, `customer.subscription.*`, `charge.refunded`, and 48h reconciliation. Requires `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `offers.stripe_price_id` values. |
| **GoHighLevel (GHL)** | **Requires credentials & endpoint verification** | `ghl.server.ts` and `/api/v1/webhooks/ghl` are implemented with 3x retry on 5xx/network, 4xx abort, legal footer, and `webhook_receipts` idempotency. Exact GHL API v2 conversation/message endpoint path, auth scopes, and GHL's native webhook signing header must be confirmed against your GHL plan docs. |
| **n8n** | **Requires credentials & workflow build** | `n8n.server.ts`, `/api/v1/webhooks/n8n`, HMAC signing (`X-Trinity-Signature`), 15m stuck-job recovery, and `docs/N8N.md` are ready. Requires `N8N_BASE_URL`, `N8N_HMAC_SECRET`, and building the 7 workflows in n8n. |
| **Apify** | **Requires credentials** | `runApifyActor` in `external-adapters.server.ts` calls `POST /v2/acts/{actorId}/runs`. Missing dataset polling/pagination and cost tracking into `model_usage_logs`. Requires `APIFY_API_TOKEN`. |
| **fal.ai** | **Requires credentials** | `runFalModel` calls `POST https://queue.fal.run/{modelId}`. Missing status polling/webhook handler to retrieve generated image URLs and upload to private Storage. Requires `FAL_KEY`. |
| **LTX Studio** | **Requires credentials & verified API docs** | `runLtxStudioRender` is a config-gated adapter (`LTX_STUDIO_API_KEY`, `LTX_STUDIO_ENDPOINT`). LTX Studio's public API endpoint/job-status schema must be verified against current LTX developer documentation before live calls. |
| **Gmail** | **Not implemented (config check only)** | `getIntegrationsHealth()` checks `GMAIL_ACCESS_TOKEN`, but no OAuth2 flow, inbox/thread retrieval, or draft creation exists yet. |
| **Framer** | **Partially operational (webhook only) / Unsupported full-site REST** | `notifyFramerCms` posts to `FRAMER_WEBHOOK_URL`. Framer does not offer a public REST API to programmatically generate full custom multi-page sites; integration must target Framer CMS / Plugin sync. |
| **Telegram** | **Requires credentials** | `sendTelegramAlert` in `telegram.server.ts` is wired to Bot API `sendMessage`. Requires `ALERT_TELEGRAM_BOT_TOKEN` and `ALERT_TELEGRAM_CHAT_ID`. |
