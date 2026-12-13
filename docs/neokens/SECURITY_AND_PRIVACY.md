# Security and Privacy
- `NEOKENS_API_KEY` is strictly server-side only (never in `VITE_*`, browser bundles, or logs).
- `redactSensitiveContext()` strips secrets, Bearer tokens, and passwords before sending prompts to external gateways.
- Prompts sent through Neokens are transmitted to Neokens V2 and upstream model providers; financial/auth/security decisions are never cached.
