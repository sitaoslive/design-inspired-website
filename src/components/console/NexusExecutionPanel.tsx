import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {getNexusExecutionDetailsFn,recoverNexusOutcomeFn,checkNexusProviderResultFn} from "@/lib/muse.functions";
import {formatUsdFromCents} from "@/domain/pricing";
export function NexusExecutionPanel({graphId}:{graphId:string}){
 const [open,setOpen]=useState(false);
 const qc=useQueryClient();
 const key=["nexus-execution",graphId];
 const query=useQuery({queryKey:key,queryFn:async()=>getNexusExecutionDetailsFn({headers:await getConsoleAuthHeaders(),data:{graphId}}),enabled:open});
 const recover=useMutation({mutationFn:async()=>recoverNexusOutcomeFn({headers:await getConsoleAuthHeaders(),data:{graphId}}),onSuccess:async()=>{await Promise.all([qc.invalidateQueries({queryKey:key}),qc.invalidateQueries({queryKey:["console-muse"]})]);}});
 const poll=useMutation({mutationFn:async(nodeId:string)=>checkNexusProviderResultFn({headers:await getConsoleAuthHeaders(),data:{graphId,nodeId}}),onSuccess:()=>qc.invalidateQueries({queryKey:key})});
 const d=query.data;
 return <details onToggle={e=>setOpen(e.currentTarget.open)} className="rounded-lg border border-border p-2 space-y-2"><summary className="cursor-pointer font-medium">Steps &amp; recovery</summary>{open&&<>
 {query.isPending&&<p role="status">Loading steps…</p>}{query.isError&&<p role="alert" className="text-destructive">{query.error.message}</p>}
 {d&&<><p>Reserved budget: {formatUsdFromCents(d.reservedCents)}</p>
 {d.steps.map(s=><div key={s.id} className="border-t border-border pt-2 space-y-1"><p className="font-medium">{s.order}. {s.capability.replaceAll("_"," ")}</p><p>{s.status.replaceAll("_"," ")} · Est. {formatUsdFromCents(s.estimatedCents)}</p><p>{s.description}</p>{s.result&&<p className="whitespace-pre-wrap break-words text-muted-foreground">{s.result}</p>}{s.observation&&<div><p>Provider: {s.observation.providerStatus} · {s.observation.state.replaceAll("_"," ")}</p>{s.observation.resultUrl&&<a href={s.observation.resultUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">Open provider result (may expire)</a>}</div>}{s.canPoll&&<button type="button" disabled={poll.isPending} onClick={()=>poll.mutate(s.id)} className="rounded-full border px-3 py-1">Check provider result</button>}</div>)}
 {d.canRecover&&<div className="space-y-2"><p className="text-muted-foreground">If execution stopped after all started steps saved their outcomes, recover the saved result. This never reruns steps or calls a provider.</p><button type="button" disabled={recover.isPending} onClick={()=>recover.mutate()} className="rounded-full border border-primary px-3 py-1 text-primary">Recover saved outcome</button></div>}
 {["failed","waiting_provider"].includes(d.status)&&d.reservedCents>0&&<p className="text-muted-foreground">Reservation retained until costs and provider results can be verified. Do not submit again.</p>}
 </>}{poll.isError&&<p role="alert" className="text-destructive">{poll.error.message}</p>}{recover.isError&&<p role="alert" className="text-destructive">{recover.error.message}</p>}{recover.isSuccess&&<p role="status">Saved outcome recovered.</p>}
 <button type="button" disabled={query.isFetching} onClick={()=>void query.refetch()} className="underline">Refresh steps</button>
 </>}</details>;
}
