begin;
insert into auth.users(id) values
 ('d0d00000-0000-4000-8000-000000000001'),
 ('d0d00000-0000-4000-8000-000000000002');
insert into public.workspaces(id,name) values ('d0d00000-0000-4000-8000-000000000003','ROLLBACK policy fixture');
insert into public.workspace_members(workspace_id,user_id,role) values
 ('d0d00000-0000-4000-8000-000000000003','d0d00000-0000-4000-8000-000000000001','owner');
insert into public.trinity_hq_binding(workspace_id,owner_user_id) values
 ('d0d00000-0000-4000-8000-000000000003','d0d00000-0000-4000-8000-000000000001');
set local role service_role;
do $$
declare w uuid:='d0d00000-0000-4000-8000-000000000003';
 a uuid:='d0d00000-0000-4000-8000-000000000001';
 other_a uuid:='d0d00000-0000-4000-8000-000000000002';
 ev text:='Synthetic workflow review fixture';
begin
 begin
  perform public.save_trinity_n8n_policy(w,other_a,'demo.generate',0,true,100,ev);
  raise exception 'foreign actor accepted';
 exception when raise_exception then if sqlerrm<>'bound_owner_required' then raise; end if; end;
 begin
  perform public.save_trinity_n8n_policy(w,a,'demo.generate',0,true,100,'short');
  raise exception 'missing evidence accepted';
 exception when raise_exception then if sqlerrm<>'invalid_reviewed_policy' then raise; end if; end;
 if public.save_trinity_n8n_policy(w,a,'demo.generate',0,true,100,ev)<>1 then raise exception 'create failed'; end if;
 begin
  perform public.save_trinity_n8n_policy(w,a,'demo.generate',0,true,200,ev);
  raise exception 'stale update accepted';
 exception when raise_exception then if sqlerrm<>'policy_revision_conflict' then raise; end if; end;
 if public.save_trinity_n8n_policy(w,a,'demo.generate',1,false,100,ev)<>2 then raise exception 'disable failed'; end if;
 if not exists(select 1 from public.trinity_n8n_budget_policies where workspace_id=w and kind='demo.generate' and not enabled and revision=2 and reviewed_by=a) then raise exception 'policy not persisted'; end if;
 if (select count(*) from public.events where workspace_id=w and type='n8n.policy_reviewed')<>2 then raise exception 'audit missing'; end if;
 if has_function_privilege('authenticated','public.save_trinity_n8n_policy(uuid,uuid,text,integer,boolean,integer,text)','execute') or has_table_privilege('authenticated','public.trinity_n8n_budget_policies','update') then raise exception 'browser authority exposed'; end if;
end $$;
select 'n8n policy review regression passed' as result;
rollback;
