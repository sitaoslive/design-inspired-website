\set ON_ERROR_STOP on
do $$
declare
 u uuid:='00000000-0000-4000-8000-000000005101';
 other_user uuid:='00000000-0000-4000-8000-000000005102';
 t uuid;
 external_t uuid;
begin
 if has_function_privilege('authenticated','public.claim_customer_specialist_draft(uuid,uuid,integer)','execute')
 or has_table_privilege('anon','public.customer_business_deliverables','select')
 then raise exception 'unsafe specialist draft access'; end if;
 perform public.set_business_assistant_access(u,other_user,10,30,'test',false);
 select id into t from public.customer_business_tasks where user_id=u and idempotency_key='test-51-a';
 if public.claim_customer_specialist_draft(other_user,t,100000)<>'unavailable' then raise exception 'cross tenant claim'; end if;
 if public.claim_customer_specialist_draft(u,t,100000)<>'claimed' then raise exception 'claim failed'; end if;
 if public.claim_customer_specialist_draft(u,t,100000)<>'already_claimed' then raise exception 'duplicate claim'; end if;
 if public.finish_customer_specialist_draft(other_user,t,'Draft','provider','model','request',0) then raise exception 'cross tenant finish'; end if;
 if not public.finish_customer_specialist_draft(u,t,'Draft','provider','model','request',0) then raise exception 'finish failed'; end if;
 if public.finish_customer_specialist_draft(u,t,'Duplicate','provider','model','request',0) then raise exception 'duplicate finish'; end if;
 if not exists(select 1 from public.customer_business_deliverables where task_id=t and content='Draft' and status='ready') then raise exception 'missing artifact'; end if;
 if not exists(select 1 from public.customer_business_tasks where id=t and status='open') then raise exception 'draft falsely completed business task'; end if;
 insert into public.customer_business_tasks(user_id,title,department,action_type,requires_approval,status,approval_status,idempotency_key)
 values(u,'External','sales','external_message',true,'awaiting_approval','pending','test-52-ext') returning id into external_t;
 if public.claim_customer_specialist_draft(u,external_t,100000)<>'unavailable' then raise exception 'external action allowed'; end if;
end $$;
select 'Customer specialist draft regression passed' as result;
