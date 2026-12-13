# Neokens V2 Integration
- **Base URL:** `https://api.v2.neokens.com/v1` (`NEOKENS_BASE_URL`)
- **Anthropic Messages:** `https://api.v2.neokens.com/v1/messages` (`NEOKENS_ANTHROPIC_URL`)
- **Auth:** `Authorization: Bearer <NEOKENS_API_KEY>` for OpenAI-compatible `/models` and `/chat/completions`; `x-api-key: <NEOKENS_API_KEY>` + `anthropic-version: 2023-06-01` for `/v1/messages`.
- **Adapter:** `src/services/neokens.server.ts`. Never exposes `NEOKENS_API_KEY` to the browser; reports `CONFIGURATION REQUIRED` when unset.
