\set ON_ERROR_STOP on
-- Run after the full fresh-install regression on a disposable database.
insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000005001'),
 ('00000000-0000-4000-8000-000000005002'),
 ('00000000-0000-4000-8000-000000005003');
do $$
declare
 u uuid := '00000000-0000-4000-8000-000000005001';
 other_user uuid := '00000000-0000-4000-8000-000000005002';
 actor uuid := '00000000-0000-4000-8000-000000005003';
 task uuid;
 approval uuid;
begin
 if has_function_privilege('authenticated','public.set_business_assistant_access(uuid,uuid,integer,integer,text,boolean)','execute')
 or has_function_privilege('anon','public.reserve_business_assistant_request(uuid,integer)','execute')
 or has_table_privilege('authenticated','public.customer_business_access','update')
 or has_table_privilege('anon','public.customer_business_request_attempts','insert')
 or has_function_privilege('authenticated','public.decide_business_approval(uuid,uuid,text,text)','execute')
 then raise exception 'unsafe access control'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'not_granted' then raise exception 'ungated access'; end if;
 if not public.set_business_assistant_access(u,actor,2,30,'pilot',false) then raise exception 'grant failed'; end if;
 if public.reserve_business_assistant_request(other_user,100000) <> 'not_granted' then raise exception 'cross-user access'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'reserved' then raise exception 'reservation failed'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'reserved' then raise exception 'second reservation failed'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'exhausted' then raise exception 'quota bypass'; end if;
 if not public.set_business_assistant_access(u,actor,2,30,'renew pilot',false) then raise exception 'grant update failed'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'exhausted' then raise exception 'grant reset used allowance'; end if;
 if not public.set_business_assistant_access(u,actor,3,30,'revoke pilot',true) then raise exception 'revoke failed'; end if;
 if public.reserve_business_assistant_request(u,100000) <> 'revoked' then raise exception 'revocation bypass'; end if;
 if not public.set_business_assistant_access(other_user,actor,3,30,'second pilot',false) then raise exception 'second grant failed'; end if;
 if public.reserve_business_assistant_request(other_user,1) <> 'platform_daily_limit' then raise exception 'global limit bypass'; end if;
 insert into public.customer_business_tasks(user_id,title,department,status,action_type,connector_key,requires_approval,approval_status,idempotency_key)
 values(u,'External action','sales','blocked','external_message','google_workspace',true,'needs_connection','test-approval-50') returning id into task;
 insert into public.customer_business_approvals(user_id,task_id,title,action_type,connector_key,status)
 values(u,task,'External action','external_message','google_workspace','needs_connection') returning id into approval;
 begin
  perform public.decide_business_approval(other_user,approval,'rejected','');
  raise exception 'cross-user decision accepted';
 exception when others then if sqlerrm <> 'approval_unavailable' then raise; end if; end;
 begin
  perform public.decide_business_approval(u,approval,'approved','');
  raise exception 'unconnected approval accepted';
 exception when others then if sqlerrm <> 'connection_required' then raise; end if; end;
 if public.decide_business_approval(u,approval,'rejected','not needed') <> 'not_started' then raise exception 'reject failed'; end if;
 if not exists(select 1 from public.customer_business_tasks where id=task and status='cancelled' and approval_status='rejected') then raise exception 'task not updated atomically'; end if;
 if not exists(select 1 from public.customer_business_approvals where id=approval and status='rejected') then raise exception 'approval not recorded'; end if;
 begin
  perform public.decide_business_approval(u,approval,'rejected','again');
  raise exception 'duplicate decision accepted';
 exception when others then if sqlerrm <> 'approval_unavailable' then raise; end if; end;
end $$;
select 'Business assistant access and approval regression passed' as result;
