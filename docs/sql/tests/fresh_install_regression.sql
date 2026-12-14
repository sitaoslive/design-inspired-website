\set ON_ERROR_STOP on
-- Fresh database only. Minimal auth/storage compatibility fixtures, not live Supabase.
create schema auth;
create table auth.users(id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:greatest(0,array_length(string_to_array(name,'/'),1)-1)]$$;
\ir ../ALL_MIGRATIONS_COMBINED.sql
do $$begin
 if to_regclass('public.project_intakes') is null or to_regclass('public.customer_brands') is null or to_regclass('public.daily_operations_reviews') is null then raise exception 'missing internal tables'; end if;
 if not exists(select 1 from pg_attribute where attrelid='public.deliverables'::regclass and attname='mime_type' and not attisdropped) then raise exception 'missing delivery fields'; end if;
 if has_function_privilege('authenticated','public.publish_project_deliverables(uuid,uuid,uuid)','execute') then raise exception 'unsafe publication privilege'; end if;
 if (select count(*) from public.plans)<>3 then raise exception 'default plans missing'; end if;
end $$;
select 'Full SQL installation regression checks passed' as result;
