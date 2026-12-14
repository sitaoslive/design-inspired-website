begin;
-- All ledger writers must share the customer advisory lock.
alter table public.credit_ledger add column if not exists admin_request_id uuid;
alter table public.credit_ledger add column if not exists adjusted_by uuid references auth.users(id);
create unique index if not exists credit_ledger_admin_request_once on public.credit_ledger(admin_request_id) where admin_request_id is not null;

create or replace function public.customer_credit_balance(p_user uuid)
returns bigint language sql stable security invoker set search_path=public,pg_temp as $$
 select coalesce(sum(delta),0) from public.credit_ledger where user_id=p_user;
$$;
revoke all on function public.customer_credit_balance(uuid) from public,anon,authenticated;
grant execute on function public.customer_credit_balance(uuid) to service_role;

create or replace function public.adjust_customer_credits(p_workspace uuid,p_actor uuid,p_user uuid,p_request uuid,p_delta integer,p_reason text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_balance bigint; v_existing public.credit_ledger%rowtype;
begin
 if p_request is null or p_user is null or p_delta is null or p_delta=0 or p_delta not between -100000 and 100000 or p_reason is null or length(trim(p_reason)) not between 1 and 500 then
   raise exception 'invalid_credit_adjustment';
 end if;
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into v_existing from public.credit_ledger where admin_request_id=p_request;
 if found then
   if v_existing.user_id<>p_user or v_existing.adjusted_by is distinct from p_actor or v_existing.delta<>p_delta or v_existing.reason<>trim(p_reason) then raise exception 'request_conflict'; end if;
   return jsonb_build_object('balance',public.customer_credit_balance(p_user),'duplicate',true);
 end if;
 v_balance:=public.customer_credit_balance(p_user);
 if v_balance+p_delta<0 then raise exception 'insufficient_credits'; end if;
 insert into public.credit_ledger(user_id,delta,reason,admin_request_id,adjusted_by) values(p_user,p_delta,trim(p_reason),p_request,p_actor);
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload)
 values(p_workspace,'user:'||p_actor::text,'customer',p_user,'credits.adjusted',jsonb_build_object('delta',p_delta,'reason',trim(p_reason),'request_id',p_request));
 return jsonb_build_object('balance',v_balance+p_delta,'duplicate',false);
end $$;
revoke all on function public.adjust_customer_credits(uuid,uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.adjust_customer_credits(uuid,uuid,uuid,uuid,integer,text) to service_role;
commit;
