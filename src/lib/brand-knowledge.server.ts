import type {SupabaseClient} from "@supabase/supabase-js";
import {requireBrandCustomer} from "./customer-brands.server";
import {knowledgeFactsSchema,confirmedKnowledgeContext,type KnowledgeFact} from "@/domain/brand-knowledge";
export async function getConfirmedBrandKnowledge(db:SupabaseClient,userId:string,brandId:string|null){
 const {data,error}=await db.from("brand_knowledge_versions").select("revision,facts").eq("user_id",userId).eq("brand_key",brandId??"primary").order("revision",{ascending:false}).limit(1).maybeSingle();
 if(error)throw new Error("Brand knowledge unavailable. Check migration 0032.");
 return {revision:data?Number(data.revision):null,context:data?confirmedKnowledgeContext(knowledgeFactsSchema.parse(data.facts)):""};
}
export async function getBrandKnowledge(brandId?:string){
 const {db,userId}=await requireBrandCustomer();
 if(brandId){const {data,error}=await db.from("customer_brands").select("id").eq("id",brandId).eq("user_id",userId).single();if(error||!data)throw new Error("Brand unavailable");}
 const {data,error}=await db.from("brand_knowledge_versions").select("revision,facts,created_at").eq("user_id",userId).eq("brand_key",brandId??"primary").order("revision",{ascending:false}).limit(20);
 if(error)throw new Error("Brand knowledge unavailable. Check migration 0032.");
 return (data??[]).map(r=>({revision:Number(r.revision),facts:knowledgeFactsSchema.parse(r.facts),createdAt:String(r.created_at)}));
}
export async function saveBrandKnowledge(input:{brandId?:string|undefined;revision:number;facts:KnowledgeFact[]}){
 const {db,userId}=await requireBrandCustomer();
 const {data,error}=await db.rpc("save_brand_knowledge",{p_user:userId,p_brand:input.brandId??null,p_revision:input.revision,p_facts:input.facts});
 if(error||!Number.isInteger(data))throw new Error(error?.message.includes("knowledge_changed")?"Brand knowledge changed. Reload before saving.":"Could not save knowledge.");
 return {revision:Number(data)};
}
