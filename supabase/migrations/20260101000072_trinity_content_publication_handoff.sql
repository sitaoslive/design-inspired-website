begin;
alter table public.trinity_social_posts add column if not exists source_plan_id uuid references public.trinity_content_plans(id) on delete restrict;
create unique index if not exists trinity_social_plan_channel_unique on public.trinity_social_posts(workspace_id,source_plan_id,channel) where source_plan_id is not null;

create or replace function public.prepare_trinity_content_publication(p_workspace uuid,p_actor uuid,p_plan uuid,p_channel text,p_account text,p_asset text,p_privacy text,p_kids boolean,p_synthetic boolean,p_schedule timestamptz)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_content_plans%rowtype; existing public.trinity_social_posts%rowtype; new_id uuid; v_title text; v_caption text;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 if p_channel not in ('instagram','youtube') or p_privacy not in ('public','unlisted','private') or (p_channel='instagram' and p_privacy<>'public') or coalesce(length(p_account),0) not between 1 and 200 or coalesce(length(p_asset),0) not between 1 and 2000 or p_asset not like 'https://%' or p_schedule is null or p_schedule<now()-interval '5 minutes' or p_schedule>now()+interval '30 days' or p_kids is null or p_synthetic is null then raise exception 'invalid_publication'; end if;
 select * into r from public.trinity_content_plans where id=p_plan and workspace_id=p_workspace for update;
 if not found then raise exception 'content_plan_unavailable'; end if;
 select * into existing from public.trinity_social_posts where workspace_id=p_workspace and source_plan_id=p_plan and channel=p_channel;
 if found then return jsonb_build_object('id',existing.id,'status',existing.status,'created',false); end if;
 if r.state<>'render_requested' or r.graph_id is null or not exists(select 1 from public.nexus_task_graphs g join public.nexus_task_nodes n on n.graph_id=g.id and n.workspace_id=g.workspace_id where g.id=r.graph_id and g.workspace_id=p_workspace and g.status='completed' and n.capability_id='ltx_video' and n.status='completed' and n.provider_reconciled_at is not null and n.provider_observation->>'state'='result_available') then raise exception 'render_requires_reconciliation'; end if;
 v_title:=case when p_channel='instagram' then left(r.plan->>'hook',100) else r.plan->>'youtubeTitle' end;
 v_caption:=case when p_channel='instagram' then r.plan->>'instagramCaption' else r.plan->>'youtubeDescription' end;
 if coalesce(length(v_title),0) not between 1 and 100 or coalesce(length(v_caption),0) not between 1 and 2200 then raise exception 'invalid_content_plan'; end if;
 insert into public.trinity_social_posts(workspace_id,owner_id,source_plan_id,channel,account_id,title,caption,asset_url,campaign,privacy,made_for_kids,synthetic_media,scheduled_for,status)
 values(p_workspace,p_actor,p_plan,p_channel,p_account,v_title,v_caption,p_asset,'daily-'||r.plan_date::text,p_privacy,p_kids,p_synthetic,p_schedule,'draft') returning id into new_id;
 return jsonb_build_object('id',new_id,'status','draft','created',true);
end $$;
revoke all on function public.prepare_trinity_content_publication(uuid,uuid,uuid,text,text,text,text,boolean,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.prepare_trinity_content_publication(uuid,uuid,uuid,text,text,text,text,boolean,boolean,timestamptz) to service_role;
commit;
