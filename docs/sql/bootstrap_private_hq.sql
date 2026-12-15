\set ON_ERROR_STOP on
-- Operator only. Run with a confirmed Auth UUID, never an email or invented identity.
-- psql "$HQ_DATABASE_URL" -v owner_id='<verified UUID>' -f docs/sql/bootstrap_private_hq.sql
-- This file does not create Auth users, send email, switch deployments or activate providers.
begin;
select set_config('trinity.bootstrap_owner', :'owner_id', true);
lock table public.workspaces, public.workspace_members, public.trinity_hq_binding in share row exclusive mode;
do $$
declare actor uuid := current_setting('trinity.bootstrap_owner')::uuid;
        w uuid;
begin
  if not exists (select 1 from auth.users where id=actor and email_confirmed_at is not null) then
    raise exception 'verified_auth_owner_required';
  end if;
  select workspace_id into w from public.trinity_hq_binding where owner_user_id=actor;
  if found then
    if not exists (select 1 from public.workspace_members where workspace_id=w and user_id=actor and role='owner') then
      raise exception 'existing_binding_invalid';
    end if;
    if exists (select 1 from public.trinity_hq_binding where owner_user_id<>actor) then
      raise exception 'multiple_hq_bindings_review_required';
    end if;
    -- Idempotent: do not reset approved budgets or overwrite existing workspace data.
    return;
  end if;
  if exists (select 1 from public.workspaces) or exists (select 1 from public.trinity_hq_binding) then
    raise exception 'existing_workspace_requires_manual_review';
  end if;
  insert into public.workspaces(name,daily_send_cap,daily_demo_quota,timezone,monthly_revenue_target_cents)
    values ('Trinity HQ',1,1,'America/Bogota',4000000) returning id into w;
  insert into public.workspace_members(workspace_id,user_id,role) values(w,actor,'owner');
  insert into public.neokens_gateway_config(workspace_id,status,default_routing_mode,daily_limit_cents,weekly_limit_cents,monthly_limit_cents)
    values(w,'configuration_required','economy',0,0,0);
  perform public.bind_trinity_hq(w,actor);
end $$;
select workspace_id, owner_user_id from public.trinity_hq_binding where owner_user_id=current_setting('trinity.bootstrap_owner')::uuid;
commit;
