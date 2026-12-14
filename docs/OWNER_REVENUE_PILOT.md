# Trinity first-customer revenue pilot

**Goal:** prove Trinity internally before selling autonomous business management to customers. Use the existing owner workspace, existing Company Brain, editable monthly revenue target and actual active offer catalogue. No fake customer data, payments, sales or ROI.

## Setup
1. Establish the staging migration baseline and apply through 0053. Do not replay the combined SQL on a populated database.
2. Open the owner MUSE console, choose one active offer with recorded positive estimated margin, select a batch size and enable the pilot.
3. Start with one offer that can actually be delivered. The initial recommended test is a paid WOW Reel or managed AI agent implementation, depending on your existing catalogue and capacity. No hard-coded price is substituted.
4. Run now; review the persisted receipt and existing approval queue. The pilot works without Stripe and never records a payment or grants paid access.
5. Configure TRINITY_CRON_SECRET and TRINITY_ENABLE_OWNER_REVENUE_PILOT=true in the deployment secret manager. POST /api/v1/internal/owner-revenue with Authorization: Bearer <secret> every 15 minutes. Pause in the owner console or disable the server scheduler switch. No cron service is provisioned by the source commit.

## Actual work
The cycle reads recorded net collections, target, gap, active recurring contracts, costs, pipeline and operational issues; runs deterministic specialist reviews; queues eligible demos for the selected offer; prepares private outreach drafts only for matching, reviewed creative artifacts; and prepares onboarding/renewal tasks only for recorded paid contracts. All outbound messages remain approval-gated. An unknown send or overdue project pauses new acquisition preparation. The work is bounded and transactionally recorded; duplicate ticks within 15 minutes return recently_run.

## Revenue acceptance
Track actual net collected, conversion from qualified prospect to reviewed demo, approved messages to replies, replies to proposals, paid invoices, refunds, direct cost and delivery timeliness. A queued demo, draft, proposal or payment link is not revenue. Compare results against a baseline over a real pilot period. Do not promise a target is reached without actual net payment evidence. Manual approval, verified provider integration, real creative asset generation, payment, and fulfillment are still separate release gates. The pilot does not launch paid research runs, send messages, generate media, publish content, or charge customers automatically.
