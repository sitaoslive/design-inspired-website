begin;
-- Bounded exact cosine retrieval works on ordinary PostgreSQL and Supabase.
-- An approximate pgvector index is an optional later scaling migration.
create table if not exists public.trinity_memory_vectors (
 entry_id uuid primary key references public.company_brain_entries(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 source_hash text not null,
 model text not null check(model='text-embedding-3-small:256'),
 embedding double precision[] not null check(cardinality(embedding)=256 and array_position(embedding,null) is null),
 indexed_at timestamptz not null default now()
);
alter table public.trinity_memory_vectors enable row level security;
revoke all on public.trinity_memory_vectors from public,anon,authenticated;
grant select,insert,update,delete on public.trinity_memory_vectors to service_role;
create index if not exists trinity_memory_vectors_workspace on public.trinity_memory_vectors(workspace_id);

create or replace function public.next_trinity_memory_entry(p_workspace uuid,p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare r jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_owner and role='owner') then raise exception 'owner_required'; end if;
 select to_jsonb(x) into r from (
  select b.id,b.title,left(b.content,5000) content,md5(b.title||chr(10)||b.content) source_hash
  from public.company_brain_entries b left join public.trinity_memory_vectors v on v.entry_id=b.id and v.workspace_id=b.workspace_id
  where b.workspace_id=p_workspace and b.category in ('brand_dna','playbook','offer_insight','objection') and (v.entry_id is null or v.source_hash<>md5(b.title||chr(10)||b.content))
  order by b.updated_at desc,b.id limit 1
 ) x;
 return r;
end $$;
revoke all on function public.next_trinity_memory_entry(uuid,uuid) from public,anon,authenticated;
grant execute on function public.next_trinity_memory_entry(uuid,uuid) to service_role;

create or replace function public.save_trinity_memory_vector(p_workspace uuid,p_owner uuid,p_id uuid,p_hash text,p_embedding double precision[])
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_owner and role='owner') then raise exception 'owner_required'; end if;
 if cardinality(p_embedding) is distinct from 256 or exists(select 1 from unnest(p_embedding) x where x is null or x not between -1 and 1) or not exists(select 1 from unnest(p_embedding) x where x<>0) then raise exception 'invalid_embedding'; end if;
 if not exists(select 1 from public.company_brain_entries b where id=p_id and workspace_id=p_workspace and category in ('brand_dna','playbook','offer_insight','objection') and md5(b.title||chr(10)||b.content)=p_hash) then return false; end if;
 insert into public.trinity_memory_vectors(entry_id,workspace_id,source_hash,model,embedding) values(p_id,p_workspace,p_hash,'text-embedding-3-small:256',p_embedding)
 on conflict(entry_id) do update set source_hash=excluded.source_hash,embedding=excluded.embedding,indexed_at=now() where public.trinity_memory_vectors.workspace_id=excluded.workspace_id;
 return found;
end $$;
revoke all on function public.save_trinity_memory_vector(uuid,uuid,uuid,text,double precision[]) from public,anon,authenticated;
grant execute on function public.save_trinity_memory_vector(uuid,uuid,uuid,text,double precision[]) to service_role;

create or replace function public.match_trinity_memory(p_workspace uuid,p_owner uuid,p_embedding double precision[])
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare r jsonb;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_owner and role='owner') then raise exception 'owner_required'; end if;
 if cardinality(p_embedding) is distinct from 256 or exists(select 1 from unnest(p_embedding) x where x is null or x not between -1 and 1) or not exists(select 1 from unnest(p_embedding) x where x<>0) then raise exception 'invalid_embedding'; end if;
 select coalesce(jsonb_agg(to_jsonb(y) order by y.similarity desc),'[]'::jsonb) into r from (
  select b.id,b.title,left(b.content,1000) content,b.updated_at,s.similarity
  from (select * from public.trinity_memory_vectors where workspace_id=p_workspace order by indexed_at desc limit 500) v
  join public.company_brain_entries b on b.id=v.entry_id and b.workspace_id=v.workspace_id and v.source_hash=md5(b.title||chr(10)||b.content)
  cross join lateral (select sum(x*y)/nullif(sqrt(sum(x*x)*sum(y*y)),0) similarity from unnest(v.embedding,p_embedding) as pairs(x,y)) s
  where s.similarity>=0.25 order by s.similarity desc,b.id limit 5
 ) y;
 return r;
end $$;
revoke all on function public.match_trinity_memory(uuid,uuid,double precision[]) from public,anon,authenticated;
grant execute on function public.match_trinity_memory(uuid,uuid,double precision[]) to service_role;
commit;
