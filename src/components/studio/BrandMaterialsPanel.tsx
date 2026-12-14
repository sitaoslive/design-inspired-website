import {sampleVisualProfile} from "@/domain/visual-reference";
import {createClientOnlyFn} from "@tanstack/react-start";
const analyzeLocalImage=createClientOnlyFn(async(file:File)=>{
 const image=await createImageBitmap(file);
 try{if(image.width>20000||image.height>20000)throw new Error("Image dimensions exceed supported range");
 const canvas=document.createElement("canvas");const scale=Math.min(1,96/Math.max(image.width,image.height));
 canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
 const ctx=canvas.getContext("2d",{willReadFrequently:true});if(!ctx)throw new Error("Image sampling unavailable");
 ctx.drawImage(image,0,0,canvas.width,canvas.height);return sampleVisualProfile(ctx.getImageData(0,0,canvas.width,canvas.height).data,image.width,image.height);
 }finally{image.close();}
});
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {listBrandMaterialsFn,uploadBrandMaterialFn} from "@/lib/studios.functions";
export function BrandMaterialsPanel({brandId}:{brandId?:string}){
 const qc=useQueryClient();
 const key=["brand-materials",brandId??"primary"];
 const data=brandId?{brandId}:{};
 const query=useQuery({queryKey:key,queryFn:async()=>listBrandMaterialsFn({headers:await getConsoleAuthHeaders(),data}),staleTime:0,refetchInterval:240000});
 const upload=useMutation({mutationFn:async(file:File)=>{
  if(file.size>5*1024*1024||!file.size)throw new Error("Choose a file up to 5 MB");
  const visualProfile=file.type.startsWith("image/")?await analyzeLocalImage(file).catch(()=>undefined):undefined;
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  return uploadBrandMaterialFn({headers:await getConsoleAuthHeaders(),data:{fileName:file.name,mimeType:file.type,base64Data:btoa(binary),...data,...(visualProfile?{visualProfile}:{})}});
 },onSuccess:()=>qc.invalidateQueries({queryKey:key})});
 return <section className="rounded-xl border border-border bg-background p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-sm">Brand materials</h3><label className="cursor-pointer rounded-full border border-primary px-4 py-2 text-xs text-primary">{upload.isPending?"Uploading…":"Upload logo, image or PDF"}<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,application/pdf" disabled={upload.isPending} onChange={e=>{const file=e.target.files?.[0];if(file)upload.mutate(file);e.target.value="";}}/></label></div>
 <p className="text-xs text-muted-foreground">Private references up to 5 MB. Images are sampled in your browser for dimensions, prominent colors and brightness. These observations are suggestions, not verified brand identity.</p>
 {query.isPending&&<p role="status" className="text-xs">Loading files…</p>}{query.isError&&<p role="alert" className="text-xs text-destructive">{query.error.message}</p>}
 {query.isSuccess&&!query.data.length&&<p className="text-xs text-muted-foreground">No saved materials yet.</p>}
 <div className="space-y-2">{query.data?.map((file,i)=><div key={i} className="rounded-lg border border-border p-3"><a href={file.url} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-primary underline">{file.name}</a>{file.profile&&<div className="mt-2 space-y-1"><p className="text-xs">{file.profile.width} × {file.profile.height} · Brightness {Math.round(file.profile.brightness*100/255)}%</p><div className="flex flex-wrap gap-2">{file.profile.palette.map(color=><span key={color} className="flex items-center gap-1 text-xs"><span className="inline-block size-5 rounded border border-border" style={{backgroundColor:color}}/>{color}</span>)}</div></div>}</div>)}</div>
 <button type="button" className="text-xs underline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Refresh file links</button>
 {upload.isError&&<p role="alert" className="text-destructive text-xs">{upload.error.message}</p>}{upload.isSuccess&&<p role="status" className="text-xs text-primary">{upload.data.note}</p>}
 </section>;
}
