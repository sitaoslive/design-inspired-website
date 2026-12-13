# n8n Workflow Contracts (`v1`)

All Console → n8n dispatches are signed with `X-Trinity-Signature` (`t=<unix>,v1=<hmac_sha256>`) and sent to `POST {N8N_BASE_URL}/webhook/v1/{kind}`.
n8n must respond `202 {"accepted": true}` immediately and report completion to `POST /api/v1/webhooks/n8n` signed with the same `N8N_HMAC_SECRET`.

## Allowed Direct Supabase Inserts (Facts Only)
n8n may insert facts only into: `prospects`, `contact_channels`, `qualification_scores`, `demos` (and upload to private `demos` / `deliverables` Storage buckets).
n8n must **never** change deal stages, send emails, or bypass Console state transitions.

## Job Kinds
1. `research.run`: `{ segment, query, city?, limit }` → finds businesses, inserts `prospects` + `contact_channels` with `source_url`.
2. `prospect.score`: `{ prospect_id }` → PageSpeed + screenshot + Claude review → inserts `qualification_scores`.
3. `demo.generate`: `{ prospect_id, kind, inputs: { website, image_urls, notes } }` → generates demo (fal.ai / LTX Studio), uploads to `demos/{workspace_id}/{demo_id}.mp4`, returns `{ demo_id, storage_path, quality_score, cost_usd_cents }`.
4. `message.draft`: `{ prospect_id, demo_id, sequence_step }` → drafts subject/body from prospect facts only (`status: 'draft'`).
5. `onboarding.start`: `{ project_id }` → sends intake form link via GHL, creates project folder.
6. `engine.monthly`: `{ project_id, period }` → prepares monthly 12 creative briefs/cuts.
7. `payments.reconcile`: `{ since_hours: 48 }` → cross-checks Stripe payments against `payments`.
