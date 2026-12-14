begin;

-- Owner-approved commercial pilot. No new provider run, send, charge or publication.
create table public.owner_revenue_pilots (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  configured_by uuid not null references auth.users(id),
  enabled boolean not null default false,
  offer_code text not null,
  batch_limit integer not null default 3 check (batch_limit between 1 and 5),
  last_attempt_at timestamptz,
  last_status text not null default 'never_run' check (last_status in ('never_run','succeeded','failed','owner_required')),
  updated_at timestamptz not null default now()
);
create table public.owner_revenue_pilot_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  offer_code text not null,
  started_at timestamptz not null default now(),
  status text not null check (status in ('succeeded','failed')),
  result jsonb not null check (jsonb_typeof(result)='object')
);
create index owner_revenue_pilot_runs_recent on public.owner_revenue_pilot_runs(workspace_id,started_at desc);
alter table public.owner_revenue_pilots enable row level security;
alter table public.owner_revenue_pilot_runs enable row level security;
revoke all on public.owner_revenue_pilots,public.owner_revenue_pilot_runs from public,anon,authenticated;
grant select,insert,update on public.owner_revenue_pilots to service_role;
grant select,insert on public.owner_revenue_pilot_runs to service_role;

create function public.save_owner_revenue_pilot(p_workspace uuid,p_actor uuid,p_enabled boolean,p_offer text,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  if p_enabled is null or p_limit is null or p_limit not between 1 and 5 or length(trim(coalesce(p_offer,''))) not between 1 and 120 then raise exception 'invalid_pilot'; end if;
  if p_enabled and not exists(select 1 from public.offers where code=p_offer and active and price_usd_cents>0 and estimated_internal_cost_cents>=0 and estimated_internal_cost_cents<price_usd_cents) then raise exception 'profitable_active_offer_required'; end if;
  insert into public.owner_revenue_pilots(workspace_id,configured_by,enabled,offer_code,batch_limit)
  values(p_workspace,p_actor,p_enabled,p_offer,p_limit)
  on conflict(workspace_id) do update set configured_by=excluded.configured_by,enabled=excluded.enabled,offer_code=excluded.offer_code,batch_limit=excluded.batch_limit,updated_at=now();
  return true;
end $$;

-- Same commercial lock and queue cap as the existing manual draft preparation path.
create function public.prepare_pilot_offer_drafts(p_workspace uuid,p_actor uuid,p_offer text,p_limit integer)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare w public.workspaces%rowtype; r record; n integer:=0; capacity integer;
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_limit'; end if;
  perform pg_advisory_xact_lock(hashtextextended('commercial-drafts:'||p_workspace::text,0));
  select * into strict w from public.workspaces where id=p_workspace;
  select greatest(0,least(p_limit,w.daily_demo_quota,w.daily_send_cap-count(*)))::integer into capacity from public.messages where workspace_id=p_workspace and status in ('draft','approved','sending');
  for r in
    select p.id as prospect_id,p.company_name,d.id as demo_id,c.id as channel_id,o.name as offer_name
    from public.prospects p
    join public.offers o on o.code=p.proposed_offer and o.code=p_offer and o.active and o.price_usd_cents>0 and o.estimated_internal_cost_cents>=0 and o.estimated_internal_cost_cents<o.price_usd_cents and o.segment in ('any',p.segment)
    join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
    join lateral(select id from public.demos where prospect_id=p.id and workspace_id=p.workspace_id and status='ready' and storage_path is not null and quality_score>=0.8 and generation_input->>'offer'=p_offer order by created_at desc limit 1)d on true
    join lateral(select id from public.contact_channels c where c.prospect_id=p.id and c.workspace_id=p.workspace_id and c.kind='email' and c.value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and c.source_url like 'https://%' and not exists(select 1 from public.suppression_list s where s.workspace_id=p_workspace and s.value in (lower(c.value),split_part(lower(c.value),'@',2),p.domain)) order by c.created_at limit 1)c on true
    where p.workspace_id=p_workspace and p.status='demo_ready' and not exists(select 1 from public.messages m where m.workspace_id=p_workspace and m.prospect_id=p.id)
    order by q.total desc,p.created_at,p.id limit capacity for update of p skip locked
  loop
    insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,status)
      values(p_workspace,r.prospect_id,r.channel_id,r.demo_id,gen_random_uuid(),0,
      'Creative concept for '||left(regexp_replace(r.company_name,'[[:cntrl:]]',' ','g'),120),
      'Hi, we prepared a speculative creative concept for your business. If you are interested, we would be happy to share the direction and discuss our '||left(regexp_replace(r.offer_name,'[[:cntrl:]]',' ','g'),120)||' offering. No obligation.','draft');
    n:=n+1;
  end loop;
  return n;
end $$;

-- Atomic per-workspace tick, with bounded work and a persisted evidence receipt.
-- The same transaction protects the owner's pause setting and the work it authorizes.
create function public.run_owner_revenue_pilot(p_workspace uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare s public.owner_revenue_pilots%rowtype; prospect record; task record; snapshot jsonb; delivery jsonb; outcome jsonb; queued integer:=0; drafts integer:=0; reviews integer:=0;
begin
  if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
  select * into s from public.owner_revenue_pilots where workspace_id=p_workspace for update;
  if not found or not s.enabled or s.configured_by<>p_actor then return jsonb_build_object('status','paused'); end if;
  if s.last_attempt_at is not null and s.last_attempt_at>now()-interval '15 minutes' then return jsonb_build_object('status','recently_run'); end if;
  update public.owner_revenue_pilots set last_attempt_at=now() where workspace_id=p_workspace;
  begin
    if not exists(select 1 from public.offers where code=s.offer_code and active and price_usd_cents>0 and estimated_internal_cost_cents>=0 and estimated_internal_cost_cents<price_usd_cents) then raise exception 'offer_no_longer_eligible'; end if;
    snapshot:=public.get_muse_business_snapshot(p_workspace,p_actor);
    perform public.run_daily_operations_review(p_workspace,p_actor);
    for task in select id from public.agent_tasks where workspace_id=p_workspace and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8 loop
      perform public.run_specialist_review(p_workspace,p_actor,task.id);
      reviews:=reviews+1;
    end loop;
    -- Avoid creating new acquisition work while uncertain sends or overdue delivery need attention.
    if (snapshot->>'gapCents')::bigint>0 and (snapshot->>'uncertain')::integer=0 and (snapshot->>'overdue')::integer=0 then
      for prospect in select p.id from public.prospects p
        join public.qualification_scores q on q.prospect_id=p.id and q.workspace_id=p.workspace_id and q.total>=11 and q.fit_score>=4
        where p.workspace_id=p_workspace and p.status='qualified' and p.proposed_offer=s.offer_code
        order by q.total desc,p.created_at,p.id limit s.batch_limit
      loop
        queued:=queued+coalesce((public.queue_acquisition_demos(p_workspace,p_actor,1,prospect.id)->>'queued')::integer,0);
      end loop;
      drafts:=public.prepare_pilot_offer_drafts(p_workspace,p_actor,s.offer_code,s.batch_limit);
    end if;
    delivery:=public.run_paid_delivery_jobs(p_workspace,p_actor,s.batch_limit);
    outcome:=jsonb_build_object('status','succeeded','snapshot',snapshot,'demosQueued',queued,'draftsPrepared',drafts,'specialistReviews',reviews,'deliveryPrepared',delivery->'prepared','deliveryFailed',delivery->'failed');
    update public.owner_revenue_pilots set last_status='succeeded' where workspace_id=p_workspace;
    insert into public.owner_revenue_pilot_runs(workspace_id,offer_code,status,result) values(p_workspace,s.offer_code,'succeeded',outcome);
    return outcome;
  exception when others then
    outcome:=jsonb_build_object('status','failed','errorCode',case when sqlerrm='offer_no_longer_eligible' then 'offer_no_longer_eligible' else sqlstate end);
    update public.owner_revenue_pilots set last_status='failed' where workspace_id=p_workspace;
    insert into public.owner_revenue_pilot_runs(workspace_id,offer_code,status,result) values(p_workspace,s.offer_code,'failed',outcome);
    return outcome;
  end;
end $$;

create function public.run_due_owner_revenue_pilots()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; outcome jsonb; processed integer:=0; failed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('owner-revenue-pilot-scheduler',0)) then return jsonb_build_object('processed',0,'failed',0,'busy',true); end if;
  for r in select workspace_id,configured_by from public.owner_revenue_pilots where enabled and (last_attempt_at is null or last_attempt_at<=now()-interval '15 minutes') order by last_attempt_at nulls first,workspace_id limit 10 for update skip locked
  loop
    if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
      update public.owner_revenue_pilots set enabled=false,last_status='owner_required' where workspace_id=r.workspace_id;
      continue;
    end if;
    outcome:=public.run_owner_revenue_pilot(r.workspace_id,r.configured_by);
    if outcome->>'status'='succeeded' then processed:=processed+1; elsif outcome->>'status'='failed' then failed:=failed+1; end if;
  end loop;
  return jsonb_build_object('processed',processed,'failed',failed,'busy',false);
end $$;
revoke all on function public.save_owner_revenue_pilot(uuid,uuid,boolean,text,integer),public.prepare_pilot_offer_drafts(uuid,uuid,text,integer),public.run_owner_revenue_pilot(uuid,uuid),public.run_due_owner_revenue_pilots() from public,anon,authenticated;
grant execute on function public.save_owner_revenue_pilot(uuid,uuid,boolean,text,integer),public.prepare_pilot_offer_drafts(uuid,uuid,text,integer),public.run_owner_revenue_pilot(uuid,uuid),public.run_due_owner_revenue_pilots() to service_role;
commit;
