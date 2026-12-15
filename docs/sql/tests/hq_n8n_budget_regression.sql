-- Synthetic rollback-only test; no external calls or production budget approval.
begin;
insert into auth.users(id) values ('d0b00000-0000-4000-8000-000000000021');
insert into public.workspaces(id,name) values
 ('d0b00000-0000-4000-8000-000000000001','ROLLBACK budget A'),
 ('d0b00000-0000-4000-8000-000000000002','ROLLBACK budget B');
insert into public.neokens_gateway_config(workspace_id,daily_limit_cents,weekly_limit_cents,monthly_limit_cents)
values ('d0b00000-0000-4000-8000-000000000001',100,100,100),
 ('d0b00000-0000-4000-8000-000000000002',0,0,0);
insert into public.trinity_n8n_budget_policies(workspace_id,kind,enabled,max_cost_cents,reviewed_by,review_evidence)
values ('d0b00000-0000-4000-8000-000000000001','demo.generate',true,60,'d0b00000-0000-4000-8000-000000000021','Synthetic workflow review'),
 ('d0b00000-0000-4000-8000-000000000002','demo.generate',true,60,'d0b00000-0000-4000-8000-000000000021','Synthetic workflow review');
insert into public.jobs(id,workspace_id,kind,status,idempotency_key,input,attempts)
values
 ('d0b00000-0000-4000-8000-000000000011','d0b00000-0000-4000-8000-000000000001','demo.generate','queued','rollback-n8n-budget-1','{}',0),
 ('d0b00000-0000-4000-8000-000000000012','d0b00000-0000-4000-8000-000000000001','demo.generate','queued','rollback-n8n-budget-2','{}',0),
 ('d0b00000-0000-4000-8000-000000000013','d0b00000-0000-4000-8000-000000000001','prospect.score','queued','rollback-n8n-budget-3','{}',0),
 ('d0b00000-0000-4000-8000-000000000014','d0b00000-0000-4000-8000-000000000002','demo.generate','queued','rollback-n8n-budget-4','{}',0);
set local role service_role;
do $$
declare w uuid:='d0b00000-0000-4000-8000-000000000001';
 other_w uuid:='d0b00000-0000-4000-8000-000000000002';
 j uuid:='d0b00000-0000-4000-8000-000000000011';
 j2 uuid:='d0b00000-0000-4000-8000-000000000012';
 j3 uuid:='d0b00000-0000-4000-8000-000000000013';
 j4 uuid:='d0b00000-0000-4000-8000-000000000014';
 result jsonb;
begin
 if public.claim_trinity_n8n_dispatch(w,j3,1)->>'reason' is distinct from 'n8n_cost_policy_missing' then raise exception 'missing policy not blocked'; end if;
 if public.claim_trinity_n8n_dispatch(other_w,j4,1)->>'reason' is distinct from 'budget_disabled_or_unconfigured' then raise exception 'zero cap not blocked'; end if;
 if public.claim_trinity_n8n_dispatch(other_w,j,1)->>'reason' is distinct from 'job_not_claimable' then raise exception 'foreign job not blocked'; end if;
 result:=public.claim_trinity_n8n_dispatch(w,j,1);
 if result->>'claimed' is distinct from 'true' or result->>'reservedCents' is distinct from '60' then raise exception 'approved claim failed: %',result; end if;
 if public.claim_trinity_n8n_dispatch(w,j,1)->>'reason' is distinct from 'job_not_claimable' then raise exception 'repeat claim not blocked'; end if;
 if public.claim_trinity_n8n_dispatch(w,j2,1)->>'reason' is distinct from 'budget_limit_exceeded' then raise exception 'shared cap not enforced'; end if;
 if (select count(*) from public.trinity_n8n_budget_holds where workspace_id=w)<>1 then raise exception 'incorrect hold count'; end if;
 if public.settle_trinity_n8n_callback(w,j,'rollback-n8n-budget-event',1,'succeeded','{}',null,repeat('a',64))<>'applied' then raise exception 'callback failed'; end if;
 if not exists(select 1 from public.trinity_n8n_budget_holds h join public.budget_reservations b on b.id=h.reservation_id where h.job_id=j and b.status='reserved' and b.reserved_cents=60) then raise exception 'unverified callback released funds'; end if;
 if has_function_privilege('authenticated','public.claim_trinity_n8n_dispatch(uuid,uuid,integer)','execute') or has_table_privilege('authenticated','public.trinity_n8n_budget_policies','update') then raise exception 'unsafe browser authority'; end if;
end $$;
select 'n8n shared budget regression passed' as result;
rollback;
