import {useState} from "react";
import {useQuery,useMutation} from "@tanstack/react-query";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {getCustomerBillingFn,startCustomerCheckoutFn,openCustomerBillingPortalFn} from "@/lib/customer-billing.functions";
export function CustomerBillingPanel(){
 const q=useQuery({queryKey:["customer-billing"],queryFn:async()=>getCustomerBillingFn({headers:await getConsoleAuthHeaders()})});
 const [selected,setSelected]=useState("");
 const start=useMutation({mutationFn:async(input:{planSlug:"spark"|"director"|"studio";revision:number})=>startCustomerCheckoutFn({headers:await getConsoleAuthHeaders(),data:input}),onSuccess:r=>{window.location.assign(r.url);}});
 const manage=useMutation({mutationFn:async()=>openCustomerBillingPortalFn({headers:await getConsoleAuthHeaders()}),onSuccess:r=>{window.location.assign(r.url);}});
 const d=q.data,c=d?.contract;
 const blocked=!!c&&!["expired","canceled","pending"].includes(c.status);
 const plan=d?.plans.find(p=>p.slug===selected);
 return <section className="mt-6 rounded-2xl border border-border bg-card p-5 space-y-3"><div className="flex justify-between gap-2"><h2 className="font-display text-2xl">Membership & billing</h2><button type="button" className="text-xs underline" onClick={()=>void q.refetch()}>Refresh status</button></div>
 {q.isPending&&<p>Loading billing…</p>}{q.isError&&<p role="alert" className="text-destructive text-sm">{q.error.message}</p>}
 {d&&<><p className="text-sm">Effective studio access: <strong>{d.accessPlan}</strong> · {d.balance} available credits</p>{c&&<div className="rounded-lg border border-border p-3 text-sm"><p>Subscription: {c.planSlug} · {c.status}</p><p>${(c.priceCents/100).toFixed(2)}/month · {c.credits} credits per paid period</p>{c.paidThrough&&<p>Paid through {new Date(c.paidThrough).toLocaleDateString()}</p>}{c.canManage&&<button type="button" disabled={manage.isPending} className="mt-2 text-primary underline" onClick={()=>manage.mutate()}>Manage payment method or cancel in Stripe</button>}</div>}
 <p className="text-xs text-muted-foreground">A saved preference is not a payment. Credits are added only after a verified paid invoice. Unused credits carry forward; access follows the paid period. Refund disputes require review.</p>
 {!d.enabled?<p className="text-sm">Online membership checkout is not enabled by the administrator.</p>:!blocked&&<><div className="grid sm:grid-cols-3 gap-2">{d.plans.filter(p=>p.enabled&&p.priceCents!==null&&p.credits>0&&(!c||c.status!=="pending"||p.slug===c.planSlug)).map(p=><button type="button" key={p.slug} onClick={()=>setSelected(p.slug)} className={"rounded-xl border p-3 text-left "+(selected===p.slug?"border-primary":"border-border")}><strong>{p.name}</strong><p>${((p.priceCents??0)/100).toFixed(2)}/mo</p><p className="text-xs">{p.credits} credits / paid month</p></button>)}</div>{plan&&<button type="button" disabled={start.isPending} onClick={()=>start.mutate({planSlug:plan.slug as "spark"|"director"|"studio",revision:plan.revision})} className="rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground">Continue to secure subscription checkout</button>}</>}
 {start.isError&&<p role="alert" className="text-destructive text-sm">{start.error.message}</p>}{manage.isError&&<p role="alert" className="text-destructive text-sm">{manage.error.message}</p>}</>}
 </section>;
}
