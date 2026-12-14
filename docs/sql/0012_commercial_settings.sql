begin;
alter table public.workspaces add column if not exists monthly_revenue_target_cents integer not null default 4000000 check(monthly_revenue_target_cents>0);
alter table public.offers add column if not exists estimated_internal_cost_cents integer check(estimated_internal_cost_cents>=0);
-- Existing offers deliberately have unknown costs until approved by the owner.
commit;
