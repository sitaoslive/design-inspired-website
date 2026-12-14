begin;
create table if not exists public.brand_knowledge_versions (
 user_id uuid not null references auth.users(id) on delete cascade,
 brand_id uuid,
 brand_key text not null,
 revision integer not null check(revision>0),
 facts jsonb not null,
 created_at timestamptz not null default now(),
 primary key(user_id,brand_key,revision),
 foreign key(brand_id,user_id) references public.customer_brands(id,user_id) on delete cascade,
 check(brand_key=coalesce(brand_id::text,'primary')),
 check(jsonb_typeof(facts)='array' and jsonb_array_length(facts)<=12 and length(facts::text)<=30000)
);
alter table public.brand_knowledge_versions enable row level security;
revoke all on public.brand_knowledge_versions from public,anon,authenticated;
grant select,insert on public.brand_knowledge_versions to service_role;
alter table public.studio_jobs add column if not exists dna_knowledge_revision integer;
alter table public.video_production_bibles add column if not exists dna_knowledge_revision integer;

create or replace function public.save_brand_knowledge(p_user uuid,p_brand uuid,p_revision integer,p_facts jsonb)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare k text:=coalesce(p_brand::text,'primary'); v integer; f jsonb;
begin
 if not exists(select 1 from auth.users where id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_brand is not null and not exists(select 1 from public.customer_brands where id=p_brand and user_id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_brand is null and not exists(select 1 from public.brand_dna where user_id=p_user) then raise exception 'brand_unavailable'; end if;
 if p_facts is null or jsonb_typeof(p_facts)<>'array' then raise exception 'invalid_knowledge'; end if;
 if jsonb_array_length(p_facts)>12 or length(p_facts::text)>30000 then raise exception 'invalid_knowledge'; end if;
 for f in select value from jsonb_array_elements(p_facts) loop
  if jsonb_typeof(f)<>'object' or coalesce(f->>'layer','') not in ('business','brand','audience','product','visual','cinematic','website','marketing','commercial','competitive','creative_memory','performance')
   or coalesce(f->>'status','') not in ('confirmed','suggested')
   or coalesce(length(trim(f->>'text')),0) not between 1 and 1500
   or coalesce(length(trim(f->>'source')),0) not between 1 and 500 then raise exception 'invalid_knowledge'; end if;
 end loop;
 if (select count(distinct value->>'layer') from jsonb_array_elements(p_facts))<>jsonb_array_length(p_facts) then raise exception 'duplicate_layer'; end if;
 perform pg_advisory_xact_lock(hashtextextended('brand-knowledge:'||p_user::text||':'||k,0));
 select coalesce(max(revision),0) into v from public.brand_knowledge_versions where user_id=p_user and brand_key=k;
 if p_revision is distinct from v then raise exception 'knowledge_changed'; end if;
 insert into public.brand_knowledge_versions(user_id,brand_id,brand_key,revision,facts) values(p_user,p_brand,k,v+1,p_facts);
 return v+1;
end $$;
revoke all on function public.save_brand_knowledge(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_brand_knowledge(uuid,uuid,integer,jsonb) to service_role;
commit;
