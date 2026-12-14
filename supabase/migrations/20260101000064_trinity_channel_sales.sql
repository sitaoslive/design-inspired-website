begin;
create table if not exists public.trinity_channel_inbox (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 channel text not null check(channel in ('whatsapp','messenger','instagram')),
 account_id text not null check(length(account_id) between 1 and 100),
 sender_id text not null check(length(sender_id) between 1 and 100),
 external_id text not null check(length(external_id) between 1 and 300),
 body text not null check(length(body) between 1 and 4000),
 received_at timestamptz not null,
 opt_out boolean not null default false,
 status text not null default 'new' check(status in ('new','drafting','draft','sending','sent','review','closed')),
 draft text check(length(draft)<=1000),
 offer_code text,
 internal_note text,
 claim_token uuid,
 claim_expires_at timestamptz,
 reply_id text,
 created_at timestamptz not null default now(),
 unique(channel,account_id,external_id)
);
alter table public.trinity_channel_inbox enable row level security;
revoke all on public.trinity_channel_inbox from public,anon,authenticated;
grant select,insert,update on public.trinity_channel_inbox to service_role;
create index if not exists trinity_channel_conversation_idx on public.trinity_channel_inbox(workspace_id,channel,account_id,sender_id,received_at desc);

create or replace function public.capture_trinity_channel_message(p_owner uuid,p_channel text,p_account text,p_sender text,p_external text,p_body text,p_received timestamptz,p_opt_out boolean)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid;
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 if p_received is null or p_received>now()+interval '5 minutes' or p_opt_out is null then raise exception 'invalid_message'; end if;
 insert into public.trinity_channel_inbox(workspace_id,channel,account_id,sender_id,external_id,body,received_at,opt_out,status)
 values(w,p_channel,p_account,p_sender,p_external,p_body,p_received,p_opt_out,case when p_opt_out then 'closed' else 'new' end) on conflict(channel,account_id,external_id) do nothing;
 return found;
end $$;
revoke all on function public.capture_trinity_channel_message(uuid,text,text,text,text,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.capture_trinity_channel_message(uuid,text,text,text,text,text,timestamptz,boolean) to service_role;

create or replace function public.claim_trinity_channel_draft(p_owner uuid,p_id uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; r public.trinity_channel_inbox%rowtype; tok uuid:=gen_random_uuid();
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 update public.trinity_channel_inbox set status='review',claim_token=null,internal_note='Interrupted operation; do not replay automatically' where workspace_id=w and status in ('drafting','sending') and claim_expires_at<now();
 select * into r from public.trinity_channel_inbox i where i.workspace_id=w and i.status='new' and (p_id is null or i.id=p_id) and i.received_at>now()-interval '23 hours'
 and not exists(select 1 from public.trinity_channel_inbox x where x.workspace_id=w and x.channel=i.channel and x.account_id=i.account_id and x.sender_id=i.sender_id and (x.opt_out or x.received_at>i.received_at or (x.received_at=i.received_at and x.id>i.id)))
 order by received_at,id limit 1 for update skip locked;
 if not found then return null; end if;
 update public.trinity_channel_inbox set status='drafting',claim_token=tok,claim_expires_at=now()+interval '5 minutes' where id=r.id;
 return jsonb_build_object('id',r.id,'workspaceId',w,'token',tok,'body',r.body,'channel',r.channel);
end $$;
revoke all on function public.claim_trinity_channel_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_trinity_channel_draft(uuid,uuid) to service_role;

create or replace function public.finish_trinity_channel_draft(p_workspace uuid,p_id uuid,p_token uuid,p_draft text,p_offer text,p_note text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.trinity_channel_inbox set status=case when p_draft is null then 'review' else 'draft' end,draft=p_draft,offer_code=p_offer,internal_note=left(p_note,1000),claim_token=null,claim_expires_at=null
 where workspace_id=p_workspace and id=p_id and claim_token=p_token and status='drafting';
 return found;
end $$;
revoke all on function public.finish_trinity_channel_draft(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_channel_draft(uuid,uuid,uuid,text,text,text) to service_role;

create or replace function public.claim_trinity_channel_reply(p_workspace uuid,p_actor uuid,p_id uuid,p_text text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.trinity_channel_inbox%rowtype; tok uuid:=gen_random_uuid();
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 select * into r from public.trinity_channel_inbox where id=p_id and workspace_id=p_workspace for update;
 if not found or r.status not in ('new','draft','review') or r.claim_token is not null or r.received_at<=now()-interval '23 hours' or length(trim(coalesce(p_text,''))) not between 1 and 1000 then raise exception 'reply_not_eligible'; end if;
 -- Uncertain sends require reconciliation, never replay.
 if r.status='review' then raise exception 'reply_requires_reconciliation'; end if;
 if exists(select 1 from public.trinity_channel_inbox x where x.workspace_id=p_workspace and x.channel=r.channel and x.account_id=r.account_id and x.sender_id=r.sender_id and (x.opt_out or x.received_at>r.received_at or (x.received_at=r.received_at and x.id>r.id))) then raise exception 'conversation_changed_or_opted_out'; end if;
 if exists(select 1 from public.suppression_list where workspace_id=p_workspace and value=r.sender_id) then raise exception 'recipient_suppressed'; end if;
 update public.trinity_channel_inbox set status='sending',draft=trim(p_text),claim_token=tok,claim_expires_at=now()+interval '5 minutes' where id=r.id;
 return to_jsonb(r)||jsonb_build_object('token',tok,'approvedText',trim(p_text));
end $$;
revoke all on function public.claim_trinity_channel_reply(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_trinity_channel_reply(uuid,uuid,uuid,text) to service_role;

create or replace function public.finish_trinity_channel_reply(p_workspace uuid,p_id uuid,p_token uuid,p_reply text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 update public.trinity_channel_inbox set status=case when p_reply is null then 'review' else 'sent' end,reply_id=p_reply,internal_note=case when p_reply is null then 'Provider outcome uncertain; reconcile manually' else 'Provider accepted exact approved reply' end,claim_token=null,claim_expires_at=null where workspace_id=p_workspace and id=p_id and claim_token=p_token and status='sending';
 return found;
end $$;
revoke all on function public.finish_trinity_channel_reply(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_trinity_channel_reply(uuid,uuid,uuid,text) to service_role;
commit;
