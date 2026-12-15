begin;
-- RLS protects row-level operations, not TRUNCATE. Browser roles must never
-- receive table-wide destructive or schema-level privileges.
revoke truncate, trigger, references on all tables in schema public
  from public, anon, authenticated;
commit;
