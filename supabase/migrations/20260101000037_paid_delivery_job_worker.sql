begin;
alter table public.agent_tasks add column if not exists source_job_id uuid references public.jobs(id) on delete restrict;
create unique index if not exists paid_delivery_task_once on public.agent_tasks(source_job_id) where source_job_id is not null;
-- A paid preparation job creates an actionable internal task, not a claim that
-- onboarding email was sent or that recurring creative production is complete.
create or replace function public.run_paid_delivery_jobs(p_workspace uuid,p_actor uuid,p_limit integer default 10)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare j public.jobs%rowtype; p public.projects%rowtype; d public.deals%rowtype; payment public.payments%rowtype; task_id uuid; title_value text; details text; succeeded integer:=0; failed integer:=0;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 if p_limit is null or p_limit not between 1 and 20 then raise exception 'invalid_batch'; end if;
 for j in select * from public.jobs where workspace_id=p_workspace and kind in ('onboarding.start','engine.monthly') and
  (status='queued' or (status='failed' and finished_at<now()-interval '15 minutes')) and attempts<3
  order by created_at,id limit p_limit for update skip locked
 loop
  begin
   select * into p from public.projects where id=(j.input->>'project_id')::uuid and workspace_id=p_workspace;
   if not found then raise exception 'project_unavailable'; end if;
   select * into d from public.deals where id=p.deal_id and workspace_id=p_workspace and stage='won';
   if not found or d.service_scope_snapshot is null then raise exception 'agreement_unavailable'; end if;
   if j.kind='onboarding.start' then
    if j.idempotency_key<>'onboarding:'||p.id::text then raise exception 'invalid_job_identity'; end if;
    select * into payment from public.payments where workspace_id=p_workspace and deal_id=d.id and client_id=p.client_id and amount_usd_cents>refunded_usd_cents order by paid_at limit 1;
    if not found then raise exception 'payment_unavailable'; end if;
    if p.status='closed' then raise exception 'project_closed'; end if;
    title_value:=left('Paid client onboarding: '||(d.service_scope_snapshot->>'offerName'),200);
    details:='Verified recorded payment '||payment.id::text||'. Project '||p.id::text||'. Review the agreed scope, generate the private portal link and share it through the approved client channel. No email sent.';
   else
    if j.input->>'invoice_id' is null or j.idempotency_key<>'engine:'||(j.input->>'invoice_id') then raise exception 'invalid_job_identity'; end if;
    select * into payment from public.payments where workspace_id=p_workspace and subscription_id=p.subscription_id and client_id=p.client_id and stripe_invoice_id=j.input->>'invoice_id' and amount_usd_cents>refunded_usd_cents;
    if not found then raise exception 'renewal_payment_unavailable'; end if;
    if p.status='closed' or not exists(select 1 from public.subscriptions s where s.id=p.subscription_id and s.workspace_id=p_workspace and s.status='active') then raise exception 'subscription_requires_review'; end if;
    title_value:=left('Paid recurring production: '||(d.service_scope_snapshot->>'offerName'),200);
    details:='Verified recorded invoice '||payment.stripe_invoice_id||'. Project '||p.id::text||'. Review scope and capacity, prepare the next production cycle and obtain required approvals. No media generated or published.';
   end if;
   insert into public.agent_tasks(workspace_id,agent,title,status,result_summary,source_job_id) values(p_workspace,'delivery_lead',title_value,'queued',details,j.id)
    on conflict(source_job_id) where source_job_id is not null do nothing returning id into task_id;
   if task_id is null then select id into strict task_id from public.agent_tasks where source_job_id=j.id and workspace_id=p_workspace; end if;
   update public.jobs set status='succeeded',attempts=attempts+1,started_at=coalesce(started_at,now()),finished_at=now(),last_error=null,output=jsonb_build_object('stage','owner_task_prepared','task_id',task_id,'project_id',p.id,'payment_id',payment.id) where id=j.id;
   insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor::text,'job',j.id,'job.paid_delivery_prepared',jsonb_build_object('task_id',task_id,'project_id',p.id));
   succeeded:=succeeded+1;
  exception when others then
   update public.jobs set status='failed',attempts=attempts+1,finished_at=now(),last_error=case when sqlstate='P0001' then left(sqlerrm,150) else 'internal_preparation_failed:'||sqlstate end where id=j.id;
   failed:=failed+1;
  end;
 end loop;
 return jsonb_build_object('prepared',succeeded,'failed',failed);
end $$;
revoke all on function public.run_paid_delivery_jobs(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.run_paid_delivery_jobs(uuid,uuid,integer) to service_role;
grant delete on public.webhook_receipts to service_role;
commit;
