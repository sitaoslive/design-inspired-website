import {z} from "zod";
export const knowledgeLayers=["business","brand","audience","product","visual","cinematic","website","marketing","commercial","competitive","creative_memory","performance"] as const;
export const knowledgeLabels:Record<typeof knowledgeLayers[number],string>={business:"Business & goals",brand:"Brand identity",audience:"Audience & needs",product:"Product & benefits",visual:"Visual direction",cinematic:"Cinematic identity",website:"Website & user journey",marketing:"Marketing & channels",commercial:"Commercial offers",competitive:"Competitive landscape",creative_memory:"Creative preferences & lessons",performance:"Measured performance"};
export const knowledgeFactSchema=z.object({layer:z.enum(knowledgeLayers),text:z.string().trim().min(1).max(1500),source:z.string().trim().min(1).max(500),status:z.enum(["confirmed","suggested"])}).strict();
export const knowledgeFactsSchema=z.array(knowledgeFactSchema).max(12).refine(f=>new Set(f.map(x=>x.layer)).size===f.length,"Use one entry per layer");
export type KnowledgeFact=z.infer<typeof knowledgeFactSchema>;
export function confirmedKnowledgeContext(facts:KnowledgeFact[]){
 return facts.filter(f=>f.status==="confirmed").map(f=>({layer:f.layer,text:f.text,source:f.source})).map(f=>JSON.stringify(f)).join("\n").slice(0,16000);
}
