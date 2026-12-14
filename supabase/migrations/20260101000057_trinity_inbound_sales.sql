begin;
-- New inbound requests are assigned only to the explicitly bound private HQ.
-- Existing unscoped support records are not silently reassigned.
create table if not exists public.trinity_inbound_sales (
 id uuid primary key references public.support_inquiries(id) on delete restrict,
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 request_id uuid not null unique,
 topic text not null check(length(topic) between 1 and 100),
 attribution jsonb not null default '{}'::jsonb check(jsonb_typeof(attribution)='object'),
 status text not null default 'new' check(status in ('new','reviewed','closed')),
 owner_note text,
 created_at timestamptz not null default now(),
 reviewed_at timestamptz
);
alter table public.trinity_inbound_sales enable row level security;
revoke all on public.trinity_inbound_sales from public,anon,authenticated;
grant select,insert,update on public.trinity_inbound_sales to service_role;
revoke all on public.support_inquiries from public,anon,authenticated;
grant select,insert on public.support_inquiries to service_role;
create index if not exists trinity_inbound_queue on public.trinity_inbound_sales(workspace_id,status,created_at);
create or replace function public.capture_trinity_inquiry(p_owner uuid,p_request uuid,p_name text,p_email text,p_topic text,p_message text,p_attribution jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; i uuid;
begin
 if p_request is null or length(trim(coalesce(p_name,''))) not between 1 and 150 or length(trim(coalesce(p_email,''))) not between 3 and 255 or position('@' in p_email)=0 or length(trim(coalesce(p_topic,''))) not between 1 and 100 or length(trim(coalesce(p_message,''))) not between 5 and 4000 or jsonb_typeof(p_attribution) is distinct from 'object' or length(p_attribution::text)>1500 then raise exception 'invalid_inquiry'; end if;
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_not_configured'; end if;
 -- Serialize per request ID; never create duplicate leads on a retry.
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
 select id into i from public.trinity_inbound_sales where request_id=p_request and workspace_id=w;
 if i is not null then return i; end if;
 insert into public.support_inquiries(name,email,topic,message) values(trim(p_name),lower(trim(p_email)),trim(p_topic),trim(p_message)) returning id into i;
 insert into public.trinity_inbound_sales(id,workspace_id,request_id,topic,attribution) values(i,w,p_request,p_topic,p_attribution);
 insert into public.agent_tasks(workspace_id,agent,title,status,result_summary)
 values(w,'closer','Review website enquiry','queued','Inbound inquiry '||i::text||'. Review the request in the HQ inbox and prepare a relevant response. No message sent.');
 return i;
end $$;
revoke all on function public.capture_trinity_inquiry(uuid,uuid,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.capture_trinity_inquiry(uuid,uuid,text,text,text,text,jsonb) to service_role;

create or replace function public.review_trinity_inquiry(p_workspace uuid,p_actor uuid,p_id uuid,p_note text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 if length(trim(coalesce(p_note,''))) not between 1 and 2000 then raise exception 'note_required'; end if;
 update public.trinity_inbound_sales set status='reviewed',owner_note=trim(p_note),reviewed_at=now() where id=p_id and workspace_id=p_workspace and status='new';
 if not found then return false; end if;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'user:'||p_actor,'inquiry',p_id,'inquiry.reviewed','{}');
 return true;
end $$;
revoke all on function public.review_trinity_inquiry(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_trinity_inquiry(uuid,uuid,uuid,text) to service_role;
commit;
