begin;

-- A specialist draft is a separate, durable artifact, never proof that an external
-- business outcome occurred. A unique task key prevents duplicate model submissions.
create table public.customer_business_deliverables (
  task_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('running','ready','reconciliation_required')),
  content text check (content is null or length(content) between 1 and 16000),
  provider text,
  model_id text,
  request_id text,
  estimated_cost_cents integer check (estimated_cost_cents is null or estimated_cost_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(task_id,user_id) references public.customer_business_tasks(id,user_id) on delete cascade,
  check (status <> 'ready' or (content is not null and request_id is not null and model_id is not null))
);
create index customer_business_deliverables_user_idx on public.customer_business_deliverables(user_id,updated_at desc);
alter table public.customer_business_deliverables enable row level security;
revoke all on public.customer_business_deliverables from public,anon,authenticated;
grant select,insert,update on public.customer_business_deliverables to service_role;

create function public.claim_customer_specialist_draft(p_user uuid,p_task uuid,p_daily_limit integer)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  v_task public.customer_business_tasks%rowtype;
  v_status text;
begin
  select * into v_task from public.customer_business_tasks
    where id=p_task and user_id=p_user for update;
  if not found or v_task.action_type<>'internal_task' or v_task.requires_approval
    or v_task.status not in ('open','in_progress')
  then return 'unavailable'; end if;
  if exists(select 1 from public.customer_business_deliverables where task_id=p_task and user_id=p_user)
    then return 'already_claimed'; end if;
  v_status:=public.reserve_business_assistant_request(p_user,p_daily_limit);
  if v_status<>'reserved' then return v_status; end if;
  insert into public.customer_business_deliverables(task_id,user_id,status) values(p_task,p_user,'running');
  return 'claimed';
end;
$$;

create function public.finish_customer_specialist_draft(
  p_user uuid,p_task uuid,p_content text,p_provider text,p_model text,p_request text,p_cost integer
)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if length(trim(coalesce(p_content,''))) not between 1 and 16000
    or length(trim(coalesce(p_model,'')))=0 or length(trim(coalesce(p_request,'')))=0
    or length(trim(coalesce(p_provider,'')))=0 then raise exception 'invalid_draft'; end if;
  update public.customer_business_deliverables set status='ready',content=trim(p_content),
    provider=p_provider,model_id=p_model,request_id=p_request,estimated_cost_cents=p_cost,
    updated_at=now() where task_id=p_task and user_id=p_user and status='running';
  if not found then return false; end if;
  insert into public.customer_business_activity(user_id,event_type,title,summary,metadata)
    values(p_user,'specialist_draft_ready','Specialist draft ready',
      'A draft artifact was saved for review. No external action was performed.',
      jsonb_build_object('task_id',p_task,'request_id',p_request,'provider',p_provider,'model',p_model));
  return true;
end;
$$;
revoke all on function public.claim_customer_specialist_draft(uuid,uuid,integer),
  public.finish_customer_specialist_draft(uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.claim_customer_specialist_draft(uuid,uuid,integer),
  public.finish_customer_specialist_draft(uuid,uuid,text,text,text,text,integer) to service_role;
commit;
