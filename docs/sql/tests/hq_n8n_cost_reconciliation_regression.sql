-- Synthetic fixture transaction; no email, external billing, or persistent account.
begin;
insert into auth.users(id) values
 ('d0c00000-0000-4000-8000-000000000001'),
 ('d0c00000-0000-4000-8000-000000000002');
insert into public.workspaces(id,name) values ('d0c00000-0000-4000-8000-000000000003','ROLLBACK cost fixture');
insert into public.workspace_members(workspace_id,user_id,role) values
 ('d0c00000-0000-4000-8000-000000000003','d0c00000-0000-4000-8000-000000000001','owner');
insert into public.trinity_hq_binding(workspace_id,owner_user_id) values
 ('d0c00000-0000-4000-8000-000000000003','d0c00000-0000-4000-8000-000000000001');
insert into public.neokens_gateway_config(workspace_id,daily_limit_cents,weekly_limit_cents,monthly_limit_cents)
values ('d0c00000-0000-4000-8000-000000000003',100,100,100);
insert into public.trinity_n8n_budget_policies(workspace_id,kind,enabled,max_cost_cents,reviewed_by,review_evidence)
values ('d0c00000-0000-4000-8000-000000000003','demo.generate',true,60,'d0c00000-0000-4000-8000-000000000001','Synthetic workflow review');
insert into public.jobs(id,workspace_id,kind,status,idempotency_key,input,attempts) values
 ('d0c00000-0000-4000-8000-000000000011','d0c00000-0000-4000-8000-000000000003','demo.generate','queued','rollback-n8n-cost-1','{}',0),
 ('d0c00000-0000-4000-8000-000000000012','d0c00000-0000-4000-8000-000000000003','demo.generate','queued','rollback-n8n-cost-2','{}',0);
set local role service_role;
do $$
declare w uuid:='d0c00000-0000-4000-8000-000000000003';
 actor uuid:='d0c00000-0000-4000-8000-000000000001';
 other_actor uuid:='d0c00000-0000-4000-8000-000000000002';
 j uuid:='d0c00000-0000-4000-8000-000000000011';
 j2 uuid:='d0c00000-0000-4000-8000-000000000012';
 ev text:='Synthetic billing record fixture';
begin
 if public.claim_trinity_n8n_dispatch(w,j,1)->>'claimed' is distinct from 'true' then raise exception 'claim failed'; end if;
 begin
  perform public.reconcile_trinity_n8n_cost(w,actor,j,70,ev);
  raise exception 'running job settled';
 exception when raise_exception then if sqlerrm<>'terminal_job_required' then raise; end if; end;
 if public.settle_trinity_n8n_callback(w,j,'rollback-n8n-cost-event',1,'succeeded','{}',null,repeat('a',64))<>'applied' then raise exception 'callback failed'; end if;
 begin
  perform public.reconcile_trinity_n8n_cost(w,other_actor,j,70,ev);
  raise exception 'foreign actor settled';
 exception when raise_exception then if sqlerrm<>'bound_owner_required' then raise; end if; end;
 if public.reconcile_trinity_n8n_cost(w,actor,j,70,ev)<>'applied' then raise exception 'settlement failed'; end if;
 if public.reconcile_trinity_n8n_cost(w,actor,j,70,ev)<>'duplicate' then raise exception 'replay failed'; end if;
 begin
  perform public.reconcile_trinity_n8n_cost(w,actor,j,0,ev);
  raise exception 'modified settlement accepted';
 exception when raise_exception then if sqlerrm<>'settlement_already_recorded' then raise; end if; end;
 if public.claim_trinity_n8n_dispatch(w,j2,1)->>'reason' is distinct from 'budget_limit_exceeded' then raise exception 'actual charge not counted'; end if;
 if public.reserve_nexus_budget(w,null,30)->>'reserved' is distinct from 'true' then raise exception 'remaining budget unavailable'; end if;
 if not exists(select 1 from public.trinity_n8n_budget_holds h join public.budget_reservations b on b.id=h.reservation_id where h.job_id=j and b.status='reconciled' and b.actual_cents=70) then raise exception 'actual charge not recorded'; end if;
 if (select count(*) from public.trinity_n8n_cost_settlements where workspace_id=w)<>1 then raise exception 'duplicate cost'; end if;
 if has_function_privilege('authenticated','public.reconcile_trinity_n8n_cost(uuid,uuid,uuid,integer,text)','execute') then raise exception 'browser can settle'; end if;
end $$;
select 'n8n cost reconciliation regression passed' as result;
rollback;
