import {describe,it,expect} from "vitest";
import {knowledgeFactsSchema,confirmedKnowledgeContext} from "@/domain/brand-knowledge";
describe("Brand knowledge evidence",()=>{
 it("uses confirmed facts only",()=>{const facts=knowledgeFactsSchema.parse([{layer:"business",text:"Confirmed service",source:"Owner interview",status:"confirmed"},{layer:"competitive",text:"Unverified claim",source:"Research suggestion",status:"suggested"}]);expect(confirmedKnowledgeContext(facts)).toContain("Confirmed service");expect(confirmedKnowledgeContext(facts)).not.toContain("Unverified claim");});
 it("requires a source and unique layers",()=>{const f={layer:"business",text:"Fact",source:"",status:"confirmed"};expect(knowledgeFactsSchema.safeParse([f]).success).toBe(false);expect(knowledgeFactsSchema.safeParse([{...f,source:"Brief"},{...f,source:"Brief"}]).success).toBe(false);});
});
