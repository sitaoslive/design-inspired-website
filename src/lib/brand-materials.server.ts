import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { visualProfileSchema, semanticReferenceSchema, type VisualProfile, type SemanticReference } from "@/domain/visual-reference";

const ALLOWED_BRAND_MIME = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);

export async function uploadBrandMaterial(input: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  brandId?:string|undefined;
  visualProfile?:VisualProfile|undefined;
}): Promise<{ ok: boolean; path: string; note: string; profileId?:string }> {
  const userId = await requireCustomerUserId();
  if (!ALLOWED_BRAND_MIME.has(input.mimeType)) {
    throw new Error("Unsupported file type. Upload PNG, JPG, WEBP, or PDF.");
  }
  if(input.base64Data.length>6990508||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64Data)||input.base64Data.length%4!==0)throw new Error("Invalid file data or file exceeds 5 MB");
  const bytes = Buffer.from(input.base64Data, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error("File size must be between 1 byte and 5 MB.");
  }

  const matches = input.mimeType==="image/png"?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):input.mimeType==="image/jpeg"?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):input.mimeType==="image/webp"?bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":bytes.subarray(0,5).toString()==="%PDF-";
  if(!matches)throw new Error("File contents do not match the selected file type");
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const db = getConsoleAdminClient();
  if(input.brandId){const {data,error}=await db.from("customer_brands").select("id").eq("id",input.brandId).eq("user_id",userId).single();if(error||!data)throw new Error("Brand unavailable");}
  const storagePath = `${userId}/${input.brandId??"primary"}/${crypto.randomUUID()}_${safeName}`;

  const { error } = await db.storage
    .from("brand-materials")
    .upload(storagePath, bytes, { contentType: input.mimeType, upsert: false });

  if (error) {
    throw new Error("File could not be saved to private storage. Check brand-materials bucket configuration.");
  }

  let profileId:string|undefined;
  if(input.visualProfile&&input.mimeType.startsWith("image/")){
    const profile=visualProfileSchema.parse(input.visualProfile);
    const {data:saved,error:profileError}=await db.from("brand_reference_profiles").insert({user_id:userId,brand_id:input.brandId??null,storage_path:storagePath,file_name:safeName,width:profile.width,height:profile.height,palette:profile.palette,brightness:profile.brightness}).select("id").single();
    if(profileError||!saved)return {ok:true,path:storagePath,note:"File saved privately, but visual profile was not recorded. Check migration 0023."};
    profileId=String(saved.id);
  }
  return {
    ok: true,
    path: storagePath,
    note: `Uploaded ${safeName} to private Brand DNA storage.`,
    ...(profileId?{profileId}:{}),
  };
}

export async function listBrandMaterials(brandId?:string){
 const userId=await requireCustomerUserId();
 const db=getConsoleAdminClient();
 if(brandId){const {data,error}=await db.from("customer_brands").select("id").eq("id",brandId).eq("user_id",userId).single();if(error||!data)throw new Error("Brand unavailable");}
 const folders=brandId?[userId+"/"+brandId]:[userId+"/primary",userId];
 const owned=db.from("brand_reference_profiles").select("id,storage_path,width,height,palette,brightness,semantic_analysis,analysis_status,use_in_context").eq("user_id",userId);
 const {data:profiles,error:profileError}=await (brandId?owned.eq("brand_id",brandId):owned.is("brand_id",null));
 if(profileError)throw new Error("Reference profiles unavailable. Check migration 0023.");
 const result:{name:string;url:string;path:string;isImage:boolean;profile:(VisualProfile&{id:string;semantic:SemanticReference|null;analysisStatus:string;useInContext:boolean})|null}[]=[];
 for(const folder of folders){
  const {data,error}=await db.storage.from("brand-materials").list(folder,{limit:100,sortBy:{column:"name",order:"asc"}});
  if(error)throw new Error("Brand materials unavailable");
  for(const file of data??[]){
   if(!file.id||!file.name||file.name.includes("/"))continue;
   const {data:link,error:linkError}=await db.storage.from("brand-materials").createSignedUrl(folder+"/"+file.name,300);
   if(linkError||!link?.signedUrl)throw new Error("Could not prepare private file access");
   const row=profiles?.find(p=>p.storage_path===folder+"/"+file.name);
   result.push({name:file.name.replace(/^[a-f0-9-]{36}_|^\d+_/,""),url:link.signedUrl,path:folder+"/"+file.name,isImage:/\.(png|jpe?g|webp)$/i.test(file.name)||["image/png","image/jpeg","image/webp"].includes(String(file.metadata?.["mimetype"])),profile:row?{...visualProfileSchema.parse(row),id:String(row.id),semantic:row.semantic_analysis?semanticReferenceSchema.parse(row.semantic_analysis):null,analysisStatus:String(row.analysis_status),useInContext:row.use_in_context===true}:null});
  }
 }
 return result;
}
