-- Synthetic rollback-only regression. No external n8n calls or real user creation.
begin;
insert into public.workspaces(id,name) values
 ('d0a00000-0000-4000-8000-000000000001','ROLLBACK fixture A'),
 ('d0a00000-0000-4000-8000-000000000002','ROLLBACK fixture B');
insert into public.jobs(id,workspace_id,kind,status,idempotency_key,input,attempts,output)
values
 ('d0a00000-0000-4000-8000-000000000011','d0a00000-0000-4000-8000-000000000001','demo.generate','running','rollback-n8n-atomic-1','{}',1,'{"n8nDispatchAttempt":1}'),
 ('d0a00000-0000-4000-8000-000000000012','d0a00000-0000-4000-8000-000000000001','demo.generate','running','rollback-n8n-atomic-2','{}',1,'{"n8nDispatchAttempt":1}'),
 ('d0a00000-0000-4000-8000-000000000013','d0a00000-0000-4000-8000-000000000001','demo.generate','running','rollback-n8n-atomic-3','{}',1,'{}'),
 ('d0a00000-0000-4000-8000-000000000014','d0a00000-0000-4000-8000-000000000001','onboarding.start','running','rollback-n8n-atomic-4','{}',1,'{"n8nDispatchAttempt":1}');
set local role service_role;
do $$
declare w uuid:='d0a00000-0000-4000-8000-000000000001';
 other_w uuid:='d0a00000-0000-4000-8000-000000000002';
 j uuid:='d0a00000-0000-4000-8000-000000000011';
 j2 uuid:='d0a00000-0000-4000-8000-000000000012';
 j3 uuid:='d0a00000-0000-4000-8000-000000000013';
 j4 uuid:='d0a00000-0000-4000-8000-000000000014';
 e text:='rollback-n8n-atomic-event';
 h text:=repeat('a',64);
begin
 if public.settle_trinity_n8n_callback(w,j,e,1,'succeeded','{}',null,h)<>'applied' then raise exception 'apply failed'; end if;
 if public.settle_trinity_n8n_callback(w,j,e,1,'succeeded','{}',null,h)<>'duplicate' then raise exception 'replay failed'; end if;
 begin
  perform public.settle_trinity_n8n_callback(w,j,e,1,'succeeded','{}',null,repeat('b',64));
  raise exception 'changed replay accepted';
 exception when raise_exception then if sqlerrm<>'n8n_reconciliation_required' then raise; end if; end;
 begin
  perform public.settle_trinity_n8n_callback(other_w,j,e,1,'succeeded','{}',null,h);
  raise exception 'foreign workspace accepted';
 exception when raise_exception then if sqlerrm<>'n8n_job_not_found' then raise; end if; end;
 begin
  perform public.settle_trinity_n8n_callback(w,j2,e,1,'succeeded','{}',null,h);
  raise exception 'receipt conflict accepted';
 exception when raise_exception then if sqlerrm<>'n8n_receipt_conflict' then raise; end if; end;
 begin
  perform public.settle_trinity_n8n_callback(w,j2,e||'-stale',2,'failed','{}',null,h);
  raise exception 'stale attempt accepted';
 exception when raise_exception then if sqlerrm<>'n8n_stale_attempt' then raise; end if; end;
 begin
  perform public.settle_trinity_n8n_callback(w,j3,e||'-unmarked',1,'failed','{}',null,h);
  raise exception 'unmarked job accepted';
 exception when raise_exception then if sqlerrm<>'n8n_reconciliation_required' then raise; end if; end;
 begin
  perform public.settle_trinity_n8n_callback(w,j4,e||'-internal',1,'failed','{}',null,h);
  raise exception 'internal job accepted';
 exception when raise_exception then if sqlerrm<>'n8n_internal_job' then raise; end if; end;
 if public.settle_trinity_n8n_callback(w,j2,e||'-failure',1,'failed','{}','fixture failure',h)<>'applied' then raise exception 'failure settlement failed'; end if;
 if (select count(*) from public.events where workspace_id=w)<>2 then raise exception 'audit event count incorrect'; end if;
 if (select count(*) from public.webhook_receipts where provider='n8n' and event_id like 'rollback-n8n-atomic-event%')<>2 then raise exception 'receipt count incorrect'; end if;
 if (select output->>'requiresReview' from public.jobs where id=j)<>'true' then raise exception 'review gate missing'; end if;
 if has_function_privilege('anon','public.settle_trinity_n8n_callback(uuid,uuid,text,integer,text,jsonb,text,text)','execute') or has_function_privilege('authenticated','public.settle_trinity_n8n_callback(uuid,uuid,text,integer,text,jsonb,text,text)','execute') then raise exception 'callback exposed to browser'; end if;
end $$;
select 'atomic callback regression passed' as result;
rollback;
