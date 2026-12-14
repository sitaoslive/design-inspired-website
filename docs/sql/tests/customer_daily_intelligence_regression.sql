\set ON_ERROR_STOP on
insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000005101'),
 ('00000000-0000-4000-8000-000000005102');
insert into public.customer_business_profiles(user_id,business_name,industry,timezone)
 values ('00000000-0000-4000-8000-000000005101','First','Retail','UTC'),
 ('00000000-0000-4000-8000-000000005102','Second','Retail','UTC');
insert into public.customer_business_tasks(user_id,title,department,priority,due_at,idempotency_key)
 values ('00000000-0000-4000-8000-000000005101','First priority','sales','urgent',now()-interval '1 day','test-51-a'),
 ('00000000-0000-4000-8000-000000005102','Private second task','sales','urgent',now()-interval '1 day','test-51-b');
do $$
declare
 a uuid:='00000000-0000-4000-8000-000000005101';
 b uuid:='00000000-0000-4000-8000-000000005102';
 e jsonb;
begin
 if has_function_privilege('authenticated','public.refresh_customer_business_briefing(uuid)','execute')
 or has_function_privilege('anon','public.run_due_customer_business_reviews()','execute')
 or has_table_privilege('authenticated','public.customer_business_briefings','select')
 then raise exception 'unsafe briefing access'; end if;
 perform public.save_customer_review_settings(a,true,0);
 perform public.save_customer_review_settings(b,false,0);
 e:=public.run_due_customer_business_reviews();
 if (e->>'processed')::int<>1 then raise exception 'scheduled review failed: %',e; end if;
 select evidence into e from public.customer_business_briefings where user_id=a;
 if (e->>'overdueTasks')::int<>1 or e->'nextTasks'->0->>'title'<>'First priority'
 then raise exception 'wrong or cross-tenant evidence'; end if;
 if exists(select 1 from public.customer_business_briefings where user_id=b) then raise exception 'disabled user reviewed'; end if;
 e:=public.run_due_customer_business_reviews();
 if (e->>'processed')::int<>0 then raise exception 'duplicate scheduled review'; end if;
 perform public.refresh_customer_business_briefing(a);
 if (select count(*) from public.customer_business_briefings where user_id=a)<>1 then raise exception 'duplicate daily briefing'; end if;
 if exists(select 1 from public.customer_business_tasks where user_id=a and status<>'open') then raise exception 'review changed execution state'; end if;
end $$;
select 'Customer daily intelligence regression passed' as result;
