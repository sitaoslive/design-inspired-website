\set ON_ERROR_STOP on
-- Run after customer_credit_regression.sql in the disposable fixture only.
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table public.customer_projects(id uuid primary key,user_id uuid not null references auth.users);
alter table public.studio_assets add column user_id uuid references auth.users;
\ir ../0014_multibrand_workspace.sql
insert into customer_brands(id,user_id,brand_name) values
 ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000002','Example Brand'),
 ('00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000003','Another Brand');
insert into customer_projects(id,user_id,brand_id) values('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000007');
do $$
begin
 begin
  update customer_projects set brand_id='00000000-0000-4000-8000-000000000008';
  raise exception 'cross-account project association accepted';
 exception when foreign_key_violation then null;
 end;
 begin
  update studio_jobs set brand_id='00000000-0000-4000-8000-000000000008';
  raise exception 'cross-account job association accepted';
 exception when foreign_key_violation then null;
 end;
 begin
  insert into studio_assets(id,user_id,brand_id) values(gen_random_uuid(),'00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000008');
  raise exception 'cross-account asset association accepted';
 exception when foreign_key_violation then null;
 end;
 if has_table_privilege('authenticated','public.customer_brands','select') then raise exception 'brand profiles directly exposed'; end if;
 if has_table_privilege('authenticated','public.studio_assets','update') then raise exception 'asset attribution directly editable'; end if;
 if not exists(select 1 from storage.buckets where id='brand-materials' and public=false and file_size_limit=5242880) then raise exception 'private bucket configuration missing'; end if;
end $$;
select 'Brand isolation regression checks passed' as result;
