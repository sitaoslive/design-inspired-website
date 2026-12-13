# Spending Limits
Configured in `neokens_gateway_config` (`daily_limit_cents`, `weekly_limit_cents`, `monthly_limit_cents`) and per-agent `ai_agent_assignments.daily_budget_cents`. `executeIntelligentTask()` checks today's spend before dispatching and logs `budget_blocked` if exceeded.
