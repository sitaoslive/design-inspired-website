# Troubleshooting
- **`CONFIGURATION REQUIRED`**: Set `NEOKENS_API_KEY` in server secrets / `.env` and click **Test Connection** in `/console/models`.
- **Circuit Breaker Open**: After a Neokens failure, `trinity-intelligence.server.ts` opens the circuit for 60s and falls back to `@lovable.dev/ai-gateway`.
- **Table Missing**: Run `docs/sql/ALL_MIGRATIONS_COMBINED.sql` in Lovable Cloud / Supabase SQL Editor.
