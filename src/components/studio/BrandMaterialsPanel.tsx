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
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  return uploadBrandMaterialFn({headers:await getConsoleAuthHeaders(),data:{fileName:file.name,mimeType:file.type,base64Data:btoa(binary),...data}});
 },onSuccess:()=>qc.invalidateQueries({queryKey:key})});
 return <section className="rounded-xl border border-border bg-background p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-sm">Brand materials</h3><label className="cursor-pointer rounded-full border border-primary px-4 py-2 text-xs text-primary">{upload.isPending?"Uploading…":"Upload logo, image or PDF"}<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,application/pdf" disabled={upload.isPending} onChange={e=>{const file=e.target.files?.[0];if(file)upload.mutate(file);e.target.value="";}}/></label></div>
 <p className="text-xs text-muted-foreground">Private reference files up to 5 MB. Files are saved for your review; automatic AI visual analysis is not enabled by this library.</p>
 {query.isPending&&<p role="status" className="text-xs">Loading files…</p>}{query.isError&&<p role="alert" className="text-xs text-destructive">{query.error.message}</p>}
 {query.isSuccess&&!query.data.length&&<p className="text-xs text-muted-foreground">No saved materials yet.</p>}
 <div className="space-y-1">{query.data?.map((file,i)=><a key={i} href={file.url} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-primary underline">{file.name}</a>)}</div>
 <button type="button" className="text-xs underline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Refresh file links</button>
 {upload.isError&&<p role="alert" className="text-destructive text-xs">{upload.error.message}</p>}{upload.isSuccess&&<p role="status" className="text-xs text-primary">{upload.data.note}</p>}
 </section>;
}
