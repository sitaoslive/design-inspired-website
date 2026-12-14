import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireWorkspaceMember} from "@/services/supabase-console.server";
export const prepareCommercialDraftsFn=createServerFn({method:"POST"}).inputValidator(d=>z.object({limit:z.number().int().min(1).max(5)}).parse(d)).handler(async({data})=>{
 const ctx=await requireWorkspaceMember();
 if(ctx.role!=="owner")throw new Error("Owner access required");
 const {data:r,error}=await ctx.db.rpc("prepare_commercial_drafts",{p_workspace:ctx.workspaceId,p_actor:ctx.userId,p_limit:data.limit});
 if(error||!r)throw new Error("Draft preparation failed. Check migration 0024.");
 return {created:Number(r.created),remainingQueueCapacity:Number(r.remainingQueueCapacity)};
});
