begin;
alter table public.workspace_review_schedules add column if not exists commercial_drafts_enabled boolean not null default false;
alter table public.workspace_review_schedules add column if not exists commercial_draft_limit integer not null default 5 check(commercial_draft_limit between 1 and 5);
alter table public.workspace_review_schedules add column if not exists last_drafts_created integer;
alter table public.workspace_review_schedules add column if not exists last_drafts_at timestamptz;
create or replace function public.save_commercial_draft_schedule(p_workspace uuid,p_actor uuid,p_enabled boolean,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_enabled is null or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid_schedule'; end if;
 -- Saving draft preferences does not start the scheduler.
 insert into public.workspace_review_schedules(workspace_id,configured_by,commercial_drafts_enabled,commercial_draft_limit)
 values(p_workspace,p_actor,p_enabled,p_limit)
 on conflict(workspace_id) do update set commercial_drafts_enabled=excluded.commercial_drafts_enabled,commercial_draft_limit=excluded.commercial_draft_limit,configured_by=excluded.configured_by,updated_at=now();
 return true;
end $$;
create or replace function public.run_due_workspace_reviews()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r record; task record; succeeded integer:=0; failed integer:=0; skipped integer:=0; draft_result jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('trinity-review-scheduler',0)) then return jsonb_build_object('succeeded',0,'failed',0,'skipped',0,'busy',true); end if;
 for r in
  select s.*, (now() at time zone w.timezone)::date as day_local
  from public.workspace_review_schedules s join public.workspaces w on w.id=s.workspace_id join pg_timezone_names z on z.name=w.timezone
  where s.enabled and extract(hour from now() at time zone w.timezone)>=s.local_hour
   and s.last_run_day is distinct from (now() at time zone w.timezone)::date
   and (s.last_attempt_day is distinct from (now() at time zone w.timezone)::date or s.attempt_count<3)
   and (s.last_attempt_at is null or s.last_attempt_at<=now()-interval '15 minutes')
  order by s.last_attempt_at nulls first,s.workspace_id limit 10 for update of s skip locked
 loop
  update public.workspace_review_schedules set last_attempt_at=now(),last_attempt_day=r.day_local,attempt_count=case when r.last_attempt_day=r.day_local then r.attempt_count+1 else 1 end where workspace_id=r.workspace_id;
  if not exists(select 1 from public.workspace_members where workspace_id=r.workspace_id and user_id=r.configured_by and role='owner') then
   update public.workspace_review_schedules set enabled=false,last_status='owner_required',last_error_code=null where workspace_id=r.workspace_id;
   skipped:=skipped+1;
   continue;
  end if;
  begin
   perform public.run_daily_operations_review(r.workspace_id,r.configured_by);
   for task in select id from public.agent_tasks where workspace_id=r.workspace_id and status in ('queued','running') and review_kind in ('reply','qualified','draft','reconcile','overdue','renewal','gap','cost') order by evidence_at nulls first,created_at,id limit 8
   loop
    perform public.run_specialist_review(r.workspace_id,r.configured_by,task.id);
   end loop;
   if r.commercial_drafts_enabled then
    draft_result:=public.prepare_commercial_drafts(r.workspace_id,r.configured_by,r.commercial_draft_limit);
    update public.workspace_review_schedules set last_drafts_created=(draft_result->>'created')::int,last_drafts_at=now() where workspace_id=r.workspace_id;
   end if;
   update public.workspace_review_schedules set last_run_day=r.day_local,last_run_at=now(),last_status='succeeded',last_error_code=null where workspace_id=r.workspace_id;
   succeeded:=succeeded+1;
  exception when others then
   update public.workspace_review_schedules set last_status='failed',last_error_code=sqlstate where workspace_id=r.workspace_id;
   failed:=failed+1;
  end;
 end loop;
 insert into public.review_scheduler_health(singleton,last_tick_at,processed) values(true,now(),succeeded+failed+skipped)
 on conflict(singleton) do update set last_tick_at=excluded.last_tick_at,processed=excluded.processed;
 return jsonb_build_object('succeeded',succeeded,'failed',failed,'skipped',skipped,'busy',false);
end $$;

revoke all on function public.save_commercial_draft_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() from public,anon,authenticated;
grant execute on function public.save_commercial_draft_schedule(uuid,uuid,boolean,integer),public.run_due_workspace_reviews() to service_role;
commit;
