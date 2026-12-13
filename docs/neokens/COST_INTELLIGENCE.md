# Cost Intelligence
Every AI request logs to `public.ai_execution_logs` with `request_id`, `workspace_id`, `agent_id`, `task_category`, `provider`, `model_id`, `input_tokens`, `output_tokens`, `cached_tokens`, `estimated_cost_usd_cents`, `actual_cost_usd_cents`, and `latency_ms`. `estimateModelCostCents()` returns `null` unless verified per-1M token pricing is recorded.
