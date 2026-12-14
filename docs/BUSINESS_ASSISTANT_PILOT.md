# Business assistant: pre-Stripe pilot

The customer may create a business profile and manage recorded internal tasks without a payment. Paid model requests from MUSE are disabled by default and require a separate, owner-issued, time-limited manual grant.

## Setup in staging

1. Apply the existing migration baseline, followed by migrations 0045–0050 in order. Do not run the full install bundle against a nonempty production database.
2. Set the existing designated owner server environment variable, TRINITY_PLATFORM_OWNER_USER_ID.
3. In the owner console, Customers & access, select an account and grant Business assistant access with an expiry, monthly allowance and audit reason.
4. Configure your approved AI model provider. Set TRINITY_ENABLE_BUSINESS_ASSISTANT=true and optionally TRINITY_BUSINESS_DAILY_REQUEST_LIMIT (default 200, max 100000). The latter is a count of attempts, not a monetary budget.
5. Sign into that customer account, complete the business profile, and ask MUSE a question. Verify the allowance decreases before model invocation, including failed or uncertain model attempts. UTC calendar-month reset is automatic. Hourly per-user cap is 30 attempts.
6. Revoke the grant and verify another request is denied. Verify a different account cannot consume or modify it. The global enable switch stops new MUSE attempts; it cannot cancel requests already submitted.

No Stripe key, invoice, price or payment is needed for a pilot. Manual grants never confer paid subscription status or creative credits. Existing Stripe products and credit billing remain separate. Future paid Business OS subscriptions require their own product mapping, signed invoice activation and lifecycle reconciliation. Do not enable public checkout before those are implemented and tested.

## Control semantics

A customer approval and task transition are recorded transactionally. Rejection is allowed even if the connector is unavailable. Authorization does not dispatch an external request. Every connector still needs verified tenant-specific execution and receipts before actions can be described as completed.

Limits are request counts, not guaranteed maximum dollar spend. Configure model-provider spending caps separately. This release does not activate hosted migrations or deploy production.
