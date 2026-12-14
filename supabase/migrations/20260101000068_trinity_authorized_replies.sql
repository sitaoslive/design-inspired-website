begin;
create table if not exists public.trinity_reply_rules (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete restrict,
 owner_id uuid not null references auth.users(id) on delete restrict,
 channel text not null check(channel in ('whatsapp','messenger','instagram')),
 account_id text not null check(account_id ~ '^[0-9]{1,100}$'),
 trigger_text text not null check(length(trigger_text) between 3 and 300 and trigger_text=lower(trim(trigger_text))),
 reply_text text not null check(length(reply_text) between 5 and 1000),
 enabled boolean not null default true,
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
create unique index if not exists trinity_one_enabled_reply_rule on public.trinity_reply_rules(workspace_id,channel,account_id,trigger_text) where enabled;
alter table public.trinity_reply_rules enable row level security;
revoke all on public.trinity_reply_rules from public,anon,authenticated;
grant select,insert,update on public.trinity_reply_rules to service_role;
alter table public.trinity_channel_inbox add column if not exists auto_rule_id uuid references public.trinity_reply_rules(id) on delete restrict;
alter table public.trinity_channel_inbox add column if not exists auto_attempted_at timestamptz;
create index if not exists trinity_automatic_replies_day on public.trinity_channel_inbox(workspace_id,auto_attempted_at) where auto_attempted_at is not null;

create or replace function public.create_trinity_reply_rule(p_workspace uuid,p_actor uuid,p_channel text,p_account text,p_trigger text,p_reply text,p_days integer)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare r uuid;
begin
 if not exists(select 1 from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.workspace_id=p_workspace and b.owner_user_id=p_actor) then raise exception 'hq_owner_required'; end if;
 if p_days is null or p_days not between 1 and 30 or lower(trim(p_trigger)) ~ '(^|[^a-z])(stop|unsubscribe|cancel|baja|cancelar|refund|reembolso)([^a-z]|$)' then raise exception 'invalid_reply_rule'; end if;
 perform pg_advisory_xact_lock(hashtextextended('auto-reply:'||p_workspace::text,0));
 update public.trinity_reply_rules set enabled=false where workspace_id=p_workspace and enabled and expires_at<=now();
 if (select count(*) from public.trinity_reply_rules where workspace_id=p_workspace and enabled)>=20 then raise exception 'rule_limit'; end if;
 insert into public.trinity_reply_rules(workspace_id,owner_id,channel,account_id,trigger_text,reply_text,expires_at)
 values(p_workspace,p_actor,p_channel,p_account,lower(trim(p_trigger)),trim(p_reply),now()+make_interval(days=>p_days)) returning id into r;
 return r;
end $$;
revoke all on function public.create_trinity_reply_rule(uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.create_trinity_reply_rule(uuid,uuid,text,text,text,text,integer) to service_role;

create or replace function public.claim_trinity_auto_reply(p_owner uuid,p_accounts jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare w uuid; r record; job jsonb;
begin
 select b.workspace_id into w from public.trinity_hq_binding b join public.workspace_members m on m.workspace_id=b.workspace_id and m.user_id=b.owner_user_id and m.role='owner' where b.owner_user_id=p_owner;
 if w is null then raise exception 'hq_owner_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('auto-reply:'||w::text,0));
 -- Count attempts, including uncertain sends, not just successes.
 if (select count(*) from public.trinity_channel_inbox where workspace_id=w and auto_attempted_at>now()-interval '24 hours')>=10 then return null; end if;
 select i.id, q.id as rule_id,q.reply_text into r
 from public.trinity_channel_inbox i join public.trinity_reply_rules q on q.workspace_id=i.workspace_id and q.channel=i.channel and q.account_id=i.account_id and q.trigger_text=lower(trim(i.body))
 where i.workspace_id=w and q.owner_id=p_owner and q.enabled and q.expires_at>now() and i.status='new' and i.claim_token is null and i.received_at>now()-interval '23 hours'
 and p_accounts->>i.channel=i.account_id and not i.opt_out
 and not exists(select 1 from public.trinity_channel_inbox x where x.workspace_id=w and x.channel=i.channel and x.account_id=i.account_id and x.sender_id=i.sender_id and (x.opt_out or x.received_at>i.received_at or (x.received_at=i.received_at and x.id>i.id) or x.auto_attempted_at>now()-interval '24 hours'))
 and not exists(select 1 from public.suppression_list s where s.workspace_id=w and s.value=i.sender_id)
 order by i.received_at,i.id limit 1 for update of i skip locked;
 if not found then return null; end if;
 job:=public.claim_trinity_channel_reply(w,p_owner,r.id,r.reply_text);
 update public.trinity_channel_inbox set auto_rule_id=r.rule_id,auto_attempted_at=now() where id=r.id;
 return job||jsonb_build_object('workspaceId',w);
end $$;
revoke all on function public.claim_trinity_auto_reply(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.claim_trinity_auto_reply(uuid,jsonb) to service_role;
commit;
