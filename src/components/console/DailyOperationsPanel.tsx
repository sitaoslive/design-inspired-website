import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Link} from "@tanstack/react-router";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {getDailyOperationsReviewFn,runDailyOperationsReviewFn} from "@/lib/console.functions";
import {formatUsdFromCents} from "@/domain/pricing";
export function DailyOperationsPanel(){
 const qc=useQueryClient();
 const query=useQuery({queryKey:["daily-operations-review"],queryFn:async()=>getDailyOperationsReviewFn({headers:await getConsoleAuthHeaders()})});
 const run=useMutation({mutationFn:async()=>runDailyOperationsReviewFn({headers:await getConsoleAuthHeaders()}),onSuccess:async()=>{await Promise.all([qc.invalidateQueries({queryKey:["daily-operations-review"]}),qc.invalidateQueries({queryKey:["console-brain-goals"]})]);}});
 const row=query.data;
 const snap=row?.snapshot;
 return <section className="rounded-2xl border border-primary/40 bg-card p-5 space-y-4">
 <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="eyebrow">— Your daily command centre</p><h2 className="font-display text-2xl">What needs attention today?</h2></div><button type="button" disabled={run.isPending} onClick={()=>run.mutate()} className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{run.isPending?"Reviewing…":"Run daily review"}</button></div>
 <p className="text-xs text-muted-foreground">Review saved business records and queue internal priorities once per workspace-local day. No AI tokens, outreach, payment changes or provider requests. This review runs on demand, not on an automatic schedule.</p>
 {query.isPending&&<p role="status">Loading latest review…</p>}{query.isError&&<p role="alert" className="text-sm text-destructive">{query.error.message}</p>}
 {run.isError&&<p role="alert" className="text-sm text-destructive">{run.error.message}</p>}{run.isSuccess&&<p role="status" className="text-sm text-primary">Daily review saved. Open Company Brain to see queued tasks. Repeating today does not duplicate tasks.</p>}
 {row&&snap&&<><p className="text-xs text-muted-foreground">Snapshot: {row.review_day} · {String(snap.timezone)} · {new Date(row.captured_at).toLocaleString()}</p><div className="grid gap-3 sm:grid-cols-3">
 {([{label:"Revenue gap",value:formatUsdFromCents(Number(snap.gapCents))},{label:"Waiting replies",value:snap.replies},{label:"Due draft approvals",value:snap.drafts},{label:"Overdue projects",value:snap.overdue},{label:"Subscription periods to review",value:snap.renewals},{label:"Uncertain sends",value:snap.uncertain},{label:"Qualified prospects",value:snap.qualified},{label:"Services missing cost estimates",value:snap.missingCosts}]).map(m=><div key={m.label} className="rounded-xl border border-border bg-background p-3"><p className="text-xs text-muted-foreground">{m.label}</p><p className="font-display text-xl">{String(m.value)}</p></div>)}</div><div className="flex flex-wrap gap-4 text-sm text-primary"><Link to="/console/brain">View assigned tasks</Link><Link to="/console/queue">Review approvals</Link><Link to="/console/pipeline">Review production and sales</Link></div></>}
 </section>;
}
