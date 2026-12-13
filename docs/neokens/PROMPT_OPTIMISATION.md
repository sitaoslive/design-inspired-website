# Prompt Optimisation
Stable system instructions are separated from dynamic user prompts and stored in `public.ai_prompt_templates` (versioned per `workspace_id`, `slug`, `version`). `estimateTokensFromText()` estimates input size before execution without stripping brand guidelines or critical constraints.
