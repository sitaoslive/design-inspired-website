begin;
-- Owner-only ranked recall over the authoritative records. No duplicate memory DB,
-- embeddings service, or unbounded conversation export.
create index if not exists trinity_brain_fts_idx on public.company_brain_entries using gin(
 (setweight(to_tsvector('simple',title),'A') || setweight(to_tsvector('simple',content),'B'))
);
create index if not exists trinity_decision_fts_idx on public.muse_decisions using gin(
 (setweight(to_tsvector('simple',title),'A') || setweight(to_tsvector('simple',rationale||' '||recommended_action||' '||coalesce(outcome_note,'')),'B'))
);
create or replace function public.retrieve_trinity_memory(p_workspace uuid,p_actor uuid,p_query text)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare q tsquery; brain jsonb; decisions jsonb; terms text;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role='owner') then raise exception 'owner_required'; end if;
 select string_agg(quote_literal(word),' | ') into terms from (
  select word from unnest(tsvector_to_array(to_tsvector('simple',left(coalesce(p_query,''),4000)))) as w(word)
  where length(word)>=3 and word not in ('the','and','for','with','this','that','what','how','can','you','our','your','from','are','make','please','que','para','con','los','las','una','del','por','como') order by length(word) desc,word limit 24
 ) t;
 q:=case when terms is null then null else to_tsquery('simple',terms) end;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into brain from (
  select b.id,b.category,left(b.title,200) title,left(b.content,1000) content,b.updated_at,
  case when q is null then 0 else ts_rank_cd(setweight(to_tsvector('simple',b.title),'A')||setweight(to_tsvector('simple',b.content),'B'),q) end relevance
  from public.company_brain_entries b where b.workspace_id=p_workspace
  order by (b.category='brand_dna') desc,relevance desc,b.updated_at desc,b.id limit 8
 ) x;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into decisions from (
  select d.id,d.category,left(d.title,200) title,d.status,d.evidence,left(d.outcome_note,500) outcome_note,d.outcome_at,d.outcome_metrics,d.updated_at,
  case when q is null then 0 else ts_rank_cd(setweight(to_tsvector('simple',d.title),'A')||setweight(to_tsvector('simple',d.rationale||' '||d.recommended_action||' '||coalesce(d.outcome_note,'')),'B'),q) end relevance
  from public.muse_decisions d where d.workspace_id=p_workspace and d.owner_user_id=p_actor
  order by relevance desc,d.updated_at desc,d.id limit 8
 ) x;
 return jsonb_build_object('brain',brain,'decisions',decisions);
end $$;
revoke all on function public.retrieve_trinity_memory(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.retrieve_trinity_memory(uuid,uuid,text) to service_role;
commit;
