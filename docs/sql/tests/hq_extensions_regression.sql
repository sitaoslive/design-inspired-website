\set ON_ERROR_STOP on
-- Disposable CI database only, after all executive migrations.
-- Never apply these installation files blindly to a running HQ.
\ir ../hq_trigger_privilege_hardening.sql
\ir ../hq_service_role_runtime_grants.sql
\ir ../hq_browser_privilege_hardening.sql
\ir ../hq_dashboard_view_grant.sql
\ir ../hq_atomic_n8n_callback.sql
\ir ../hq_n8n_budget_claim.sql
\ir ../hq_n8n_cost_reconciliation.sql
\ir ../hq_n8n_reviewed_policy.sql
\ir hq_runtime_acl_regression.sql
\ir hq_n8n_atomic_callback_regression.sql
\ir hq_n8n_budget_regression.sql
\ir hq_n8n_cost_reconciliation_regression.sql
\ir hq_n8n_policy_review_regression.sql
