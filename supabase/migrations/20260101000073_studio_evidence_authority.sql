-- Customer job and creative asset mutations are performed through authenticated server functions.
-- Provider outcomes, saved generation specifications and review state must never be client-writable.
begin;
revoke insert, update, delete on public.studio_jobs, public.studio_assets from public, anon, authenticated;
grant select on public.studio_jobs, public.studio_assets to authenticated;
grant select, insert, update, delete on public.studio_jobs, public.studio_assets to service_role;
commit;
