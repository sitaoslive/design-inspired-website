import {useMutation,useQueryClient} from "@tanstack/react-query";
import {Link} from "@tanstack/react-router";
import {useState} from "react";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {prepareCommercialDraftsFn} from "@/lib/commercial-execution.functions";
export function CommercialExecutionPanel(){
 const qc=useQueryClient(),[limit,setLimit]=useState(5);
 const prepare=useMutation({mutationFn:async()=>prepareCommercialDraftsFn({headers:await getConsoleAuthHeaders(),data:{limit}}),onSuccess:()=>qc.invalidateQueries({queryKey:["console-queue"]})});
 return <section className="rounded-2xl border border-border bg-card p-5 space-y-3"><p className="eyebrow">— Commercial execution</p><h3 className="font-display text-2xl">Prepare qualified opportunities</h3><p className="text-sm text-muted-foreground">Select up to five previously qualified prospects with ready, quality-checked demos, sourced email addresses and no existing outreach. Trinity creates private review drafts only; each send still needs your approval.</p><label className="block text-sm">Maximum drafts<select value={limit} onChange={e=>setLimit(Number(e.target.value))} className="ml-2 rounded-lg border bg-background p-2">{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label><button type="button" disabled={prepare.isPending} onClick={()=>prepare.mutate()} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{prepare.isPending?"Preparing…":"Prepare review drafts"}</button>{prepare.isError&&<p role="alert" className="text-sm text-destructive">{prepare.error.message}</p>}{prepare.isSuccess&&<p role="status" className="text-sm">{prepare.data.created?prepare.data.created+" drafts saved.":"No eligible new drafts or queue capacity."} No messages sent. <Link to="/console/queue" className="text-primary underline">Open approval queue</Link></p>}</section>;
}
