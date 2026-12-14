begin;
alter table public.messages add column if not exists approved_body text;
revoke insert,update,delete on public.messages,public.suppression_list,public.contact_channels,public.prospects,public.demos from public,anon,authenticated;
grant select,insert,update on public.messages,public.suppression_list,public.contact_channels,public.prospects,public.demos to service_role;
create or replace function public.claim_approved_message(p_workspace uuid,p_actor uuid,p_message uuid,p_expected timestamptz,p_body text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare m public.messages%rowtype; c public.contact_channels%rowtype; p public.prospects%rowtype;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select * into m from public.messages where id=p_message and workspace_id=p_workspace for update;
 if not found or m.status<>'draft' or m.updated_at is distinct from p_expected then raise exception 'draft_changed'; end if;
 if m.scheduled_for>now() then raise exception 'followup_not_due'; end if;
 select * into p from public.prospects where id=m.prospect_id and workspace_id=p_workspace for update;
 if not found or (m.sequence_step=0 and p.status<>'demo_ready') or (m.sequence_step>0 and p.status<>'contacted') then raise exception 'prospect_not_eligible'; end if;
 select * into c from public.contact_channels where id=m.channel_id and workspace_id=p_workspace and prospect_id=p.id and kind='email';
 if not found or position('@' in c.value)=0 then raise exception 'recipient_unavailable'; end if;
 if m.sequence_step>0 and not exists(select 1 from public.messages where workspace_id=p_workspace and sequence_id=m.sequence_id and sequence_step=m.sequence_step-1 and status='sent') then raise exception 'previous_message_not_sent'; end if;
 if m.sequence_step=0 and not exists(select 1 from public.demos where id=m.demo_id and workspace_id=p_workspace and prospect_id=p.id and status in ('ready','approved') and storage_path is not null) then raise exception 'demo_unavailable'; end if;
 if p_body is null or length(p_body)>15000 or length(trim(p_body))<10 or position('Unsubscribe: https://' in p_body)=0 or position('{{unsubscribe' in p_body)>0 then raise exception 'footer_not_verified'; end if;
 update public.messages set status='sending',approved_body=p_body,footer_included=true,approved_at=now(),approved_by=p_actor,error=null where id=m.id;
 return jsonb_build_object('email',c.value,'subject',coalesce(m.subject,'Spec concept for your brand'),'body',p_body,'idempotencyKey',m.idempotency_key);
end $$;
create or replace function public.confirm_approved_message(p_workspace uuid,p_message uuid,p_provider_id text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare m public.messages%rowtype; p public.prospects%rowtype; sent_time timestamptz:=now();
begin
 if p_provider_id is null or length(trim(p_provider_id)) not between 1 and 300 then raise exception 'provider_id_required'; end if;
 select * into m from public.messages where id=p_message and workspace_id=p_workspace for update;
 if not found then raise exception 'message_unavailable'; end if;
 if m.status='sent' then return m.ghl_message_id=p_provider_id; end if;
 if m.status<>'sending' or m.approved_body is null then raise exception 'send_not_claimed'; end if;
 update public.messages set status='sent',sent_at=sent_time,ghl_message_id=p_provider_id,error=null where id=m.id;
 select * into p from public.prospects where id=m.prospect_id and workspace_id=p_workspace for update;
 if not found then raise exception 'prospect_unavailable'; end if;
 if m.sequence_step=0 then
  update public.demos set status='approved',approved_at=coalesce(approved_at,sent_time) where id=m.demo_id and workspace_id=p_workspace and prospect_id=p.id and status='ready';
  update public.prospects set status='contacted' where id=p.id and workspace_id=p_workspace and status='demo_ready';
  if p.status in ('demo_ready','contacted') then
   insert into public.messages(workspace_id,prospect_id,channel_id,demo_id,sequence_id,sequence_step,subject,body,scheduled_for)
   values(p_workspace,p.id,m.channel_id,m.demo_id,m.sequence_id,1,'Re: '||coalesce(m.subject,'Spec concept'),'Following up on the concept we shared. Happy to discuss whether it fits your next campaign.',sent_time+interval '4 days'),
         (p_workspace,p.id,m.channel_id,m.demo_id,m.sequence_id,2,'Re: '||coalesce(m.subject,'Spec concept'),'A final check-in. If the timing is not right, no worries.',sent_time+interval '10 days')
   on conflict(sequence_id,sequence_step) do nothing;
  end if;
 end if;
 insert into public.events(workspace_id,actor,entity,entity_id,type,payload) values(p_workspace,'ghl','message',m.id,'message.sent',jsonb_build_object('ghl_message_id',p_provider_id));
 return true;
end $$;
create or replace function public.apply_ghl_contact_event(p_workspace uuid,p_event text,p_kind text,p_email text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p record; n integer:=0; reason_value text;
begin
 if not exists(select 1 from public.workspaces where id=p_workspace) or p_event is null or length(p_event) not between 1 and 200 or p_email is null or position('@' in p_email)=0 or p_kind not in ('inbound_reply','bounce','complaint','opt_out','unsubscribe') then raise exception 'invalid_contact_event'; end if;
 insert into public.webhook_receipts(provider,event_id) values('ghl',p_event) on conflict do nothing;
 if not found then return jsonb_build_object('duplicate',true); end if;
 if p_kind='inbound_reply' then
  for p in select distinct x.id from public.prospects x join public.contact_channels c on c.prospect_id=x.id and c.workspace_id=x.workspace_id where x.workspace_id=p_workspace and c.kind='email' and c.value=lower(trim(p_email)) loop
   update public.prospects set status='replied' where id=p.id and workspace_id=p_workspace and status='contacted';
   update public.messages set status='cancelled' where workspace_id=p_workspace and prospect_id=p.id and status in ('draft','approved');
   insert into public.events(workspace_id,actor,entity,entity_id,type) values(p_workspace,'ghl','prospect',p.id,'prospect.replied');
   n:=n+1;
  end loop;
 else
  reason_value:=case when p_kind='bounce' then 'bounce' when p_kind='complaint' then 'complaint' else 'opt_out' end;
  insert into public.suppression_list(workspace_id,value,reason) values(p_workspace,lower(trim(p_email)),reason_value) on conflict(workspace_id,value) do nothing;
 end if;
 return jsonb_build_object('duplicate',false,'matchedProspects',n);
end $$;
revoke all on function public.claim_approved_message(uuid,uuid,uuid,timestamptz,text),public.confirm_approved_message(uuid,uuid,text),public.apply_ghl_contact_event(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_approved_message(uuid,uuid,uuid,timestamptz,text),public.confirm_approved_message(uuid,uuid,text),public.apply_ghl_contact_event(uuid,text,text,text) to service_role;
commit;
