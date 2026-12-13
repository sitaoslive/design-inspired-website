# Agent System Audit — Trinity CEO & Specialist Agents

**Scope:** `src/lib/console-brain.server.ts`, `src/routes/_authenticated/console/brain.tsx`, `company_brain_entries`, `studio_goals`.

## Current State
- **Trinity CEO (`generateTrinityCeoBriefing`)**: Reads up to 12 `company_brain_entries` and active `studio_goals`, then calls `runRoutedTextTask` (`balanced` tier) to produce an executive briefing.
- **Company Brain & Goal Engine**: CRUD persistence in `company_brain_entries` and `studio_goals` (`owner_agent` enum: `trinity_ceo`, `researcher`, `demo_director`, `closer`, `delivery_lead`).

## Findings & Gaps
1. **No Shared Agent Task Registry or Execution Loop (HIGH):** `studio_goals` assigns an `owner_agent`, but there is no `agent_tasks` table or coordinator that decomposes goals into concrete tasks, prevents duplicate execution, or tracks completion/failure per specialist agent.
2. **Trinity CEO Lacks Live Financial & Pipeline Context (HIGH):** `generateTrinityCeoBriefing` currently passes only `company_brain_entries` and `studio_goals`—it does not inject live monthly revenue (`payments`), active MRR, reply rate, or stuck jobs.
3. **No Per-Agent Budget or Permission Guardrails (MEDIUM):** Specialist agents do not yet have explicit tool allowlists, max-step limits, or per-agent spend caps.
4. **No Automated Post-Task Brain Learning (MEDIUM):** Win/loss outcomes and reply patterns are logged to `events`, but not automatically summarized into `company_brain_entries` (`win_loss` / `objection`).
