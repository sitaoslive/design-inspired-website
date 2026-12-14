\set ON_ERROR_STOP on
do $$
declare
 w uuid:='00000000-0000-4000-8000-000000000023';
 a uuid:='00000000-0000-4000-8000-000000000021';
 other_user uuid:='00000000-0000-4000-8000-000000000022';
 offer text;
 r jsonb;
begin
 if has_function_privilege('authenticated','public.run_owner_revenue_pilot(uuid,uuid)','execute')
 or has_function_privilege('anon','public.run_due_owner_revenue_pilots()','execute')
 or has_table_privilege('authenticated','public.owner_revenue_pilot_runs','select') then raise exception 'unsafe pilot privileges'; end if;
 if public.run_owner_revenue_pilot(w,a)->>'status'<>'paused' then raise exception 'default pilot not paused'; end if;
 select code into offer from public.offers where active and price_usd_cents>0 and estimated_internal_cost_cents>=0 and estimated_internal_cost_cents<price_usd_cents order by code limit 1;
 if offer is null then
  select code into offer from public.offers where active and price_usd_cents>0 order by code limit 1;
  update public.offers set estimated_internal_cost_cents=0 where code=offer;
 end if;
 begin
  perform public.save_owner_revenue_pilot(w,other_user,true,offer,1);
  raise exception 'nonowner enabled pilot';
 exception when others then if sqlerrm<>'owner_required' then raise; end if; end;
 perform public.save_owner_revenue_pilot(w,a,true,offer,1);
 r:=public.run_owner_revenue_pilot(w,a);
 if r->>'status'<>'succeeded' then raise exception 'pilot failed: %',r; end if;
 if not exists(select 1 from public.owner_revenue_pilot_runs where workspace_id=w and result->'snapshot'->>'targetCents' is not null) then raise exception 'missing receipt'; end if;
 if public.run_owner_revenue_pilot(w,a)->>'status'<>'recently_run' then raise exception 'duplicate tick'; end if;
 perform public.save_owner_revenue_pilot(w,a,false,offer,1);
 if public.run_owner_revenue_pilot(w,a)->>'status'<>'paused' then raise exception 'pause ignored'; end if;
end $$;
select 'Owner revenue pilot regression passed' as result;
