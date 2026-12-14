import {requireWorkspaceMember} from "@/services/supabase-console.server";
async function ownerProject(projectId:string){
 const ctx=await requireWorkspaceMember();
 if(ctx.role!=="owner")throw new Error("Owner access required");
 const {data,error}=await ctx.db.from("projects").select("id,status").eq("id",projectId).eq("workspace_id",ctx.workspaceId).single();
 if(error||!data)throw new Error("Project unavailable");
 return {ctx,project:data};
}
export async function listProjectDeliverables(projectId:string){
 const {ctx,project}=await ownerProject(projectId);
 const {data,error}=await ctx.db.from("deliverables").select("id,title,version,status,storage_path,mime_type").eq("workspace_id",ctx.workspaceId).eq("project_id",projectId).order("version",{ascending:false});
 if(error)throw new Error("Delivery files unavailable");
 const files=await Promise.all((data??[]).map(async d=>{
 const path=String(d.storage_path);
 const signed=path.startsWith(ctx.workspaceId+"/")?await ctx.db.storage.from("deliverables").createSignedUrl(path,300):null;
 return {id:String(d.id),title:String(d.title),version:Number(d.version),status:String(d.status),url:signed?.data?.signedUrl??null};
 }));
 return {status:String(project.status),files};
}
export async function stageProjectDeliverable(input:{projectId:string;title:string;mime:string;base64:string}){
 const {ctx,project}=await ownerProject(input.projectId);
 if(!["in_production","revision"].includes(String(project.status)))throw new Error("Accept the client brief before adding production files.");
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64)||input.base64.length%4!==0)throw new Error("Invalid file data");
 const bytes=Buffer.from(input.base64,"base64");
 if(!bytes.length||bytes.length>5242880)throw new Error("File must be no larger than 5 MB");
 const matches=input.mime==="image/png"?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):input.mime==="image/jpeg"?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):input.mime==="image/webp"?bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":input.mime==="application/pdf"?bytes.subarray(0,5).toString()==="%PDF-":input.mime==="video/mp4"&&bytes.subarray(4,8).toString()==="ftyp";
 if(!matches)throw new Error("File contents do not match the selected format");
 const ext=({"image/png":"png","image/jpeg":"jpg","image/webp":"webp","application/pdf":"pdf","video/mp4":"mp4"} as Record<string,string>)[input.mime];
 const path=ctx.workspaceId+"/"+input.projectId+"/"+crypto.randomUUID()+"."+ext;
 const {error:uploadError}=await ctx.db.storage.from("deliverables").upload(path,bytes,{contentType:input.mime,upsert:false});
 if(uploadError)throw new Error("Could not upload private deliverable");
 const {data,error}=await ctx.db.rpc("stage_project_deliverable",{p_workspace:ctx.workspaceId,p_actor:ctx.userId,p_project:input.projectId,p_title:input.title,p_path:path,p_mime:input.mime,p_bytes:bytes.length});
 if(error||!data)throw new Error("File registration not confirmed. Refresh before retrying; unpublished storage may need reconciliation.");
 return {ok:true};
}
export async function publishProjectDeliverables(projectId:string){
 const {ctx}=await ownerProject(projectId);
 const {data,error}=await ctx.db.rpc("publish_project_deliverables",{p_workspace:ctx.workspaceId,p_actor:ctx.userId,p_project:projectId});
 if(error||data!==true)throw new Error(error?.message.includes("production_workflow_incomplete")?"Complete the agreed production workflow first.":error?.message.includes("production_evidence_outdated")?"Review the latest file versions in the production workflow before release.":error?.message.includes("scope_incomplete")?"Upload every agreed deliverable before releasing the review.":error?.message.includes("revision_incomplete")?"Upload a new version of each requested revision.":"Cannot release review. Check project status and new files.");
 return {ok:true};
}
