import {useState,type FormEvent} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {getConsoleAuthHeaders} from "@/lib/console-client";
import {getAdminSettingsFn,saveAdminOfferFn,saveAdminPlanFn,saveAdminWorkspaceFn,saveCustomerAccessFn} from "@/lib/admin-settings.functions";

type Settings=Awaited<ReturnType<typeof getAdminSettingsFn>>;
type Offer=Settings["offers"][number];
type Plan=Settings["plans"][number];
const field="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const action="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50";
const value=(f:FormData,key:string)=>String(f.get(key)??"").trim();
function cents(s:string){if(!/^\d+(\.\d{1,2})?$/.test(s))throw new Error("Enter a dollar amount with up to two decimal places");return Math.round(Number(s)*100);}
function TextField({name,label,initial,type="text",required=true}:{name:string;label:string;initial:string|number;type?:string;required?:boolean}){
 return <label className="block text-xs">{label}<input name={name} type={type} defaultValue={initial} required={required} className={field}/></label>;
}
function OfferEditor({offer,enabled,onSaved}:{offer?:Offer;enabled:boolean;onSaved:()=>void}){
 const save=useMutation({mutationFn:async(f:FormData)=>saveAdminOfferFn({headers:await getConsoleAuthHeaders(),data:{code:offer?.code??value(f,"code"),name:value(f,"name"),segment:value(f,"segment") as "ecommerce"|"local_premium"|"launch_startup"|"any",priceCents:cents(value(f,"price")),costCents:value(f,"cost")?cents(value(f,"cost")):null,billing:value(f,"billing") as "one_time"|"monthly",deliveryDays:value(f,"days")?Number(value(f,"days")):null,revisions:Number(value(f,"revisions")),stripePriceId:value(f,"stripe"),active:f.has("active"),create:!offer}}),onSuccess:onSaved});
 return <details className="rounded-xl border border-border bg-background p-3">
  <summary className="cursor-pointer font-medium text-sm">{offer?offer.name+" · $"+(offer.priceCents/100).toFixed(2)+(offer.active?"":" · Inactive"):"＋ Create a service"}</summary>
  <form onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();save.mutate(new FormData(e.currentTarget));}} className="mt-3 space-y-3">
   <fieldset disabled={!enabled||save.isPending} className="grid gap-3 sm:grid-cols-2 disabled:opacity-70">
    {!offer&&<TextField name="code" label="Unique service code (lowercase, underscores)" initial=""/>}
    <TextField name="name" label="Service name" initial={offer?.name??""}/>
    <TextField name="price" label="Price (USD)" initial={offer?(offer.priceCents/100).toFixed(2):""}/><TextField name="cost" label="Estimated delivery cost (USD; blank if unknown)" initial={offer?.costCents==null?"":(offer.costCents/100).toFixed(2)} required={false}/>
    <label className="text-xs">Customer type<select name="segment" defaultValue={offer?.segment??"any"} className={field}><option value="any">Any business</option><option value="ecommerce">E-commerce</option><option value="local_premium">Local premium</option><option value="launch_startup">Startup / launch</option></select></label>
    <label className="text-xs">Billing<select name="billing" defaultValue={offer?.billing??"one_time"} className={field}><option value="one_time">One-time</option><option value="monthly">Monthly</option></select></label>
    <TextField name="days" label="Delivery business days (optional)" type="number" initial={offer?.deliveryDays??""} required={false}/>
    <TextField name="revisions" label="Included revision rounds" type="number" initial={offer?.revisions??1}/>
    <TextField name="stripe" label="Stripe price ID (optional; verify separately)" initial={offer?.stripePriceId??""} required={false}/>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={offer?.active??false}/>Available for new proposals</label>
    <button className={action} type="submit">{save.isPending?"Saving…":"Save service"}</button>
   </fieldset>
   <p className="text-xs text-muted-foreground">Changing price or billing detaches an unchanged old Stripe price mapping. Existing agreements are not automatically repriced.</p>
   {save.isError&&<p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
   {save.isSuccess&&<p role="status" className="text-xs text-primary">{save.data.checkoutMappingCleared?"Saved. Stripe mapping cleared; configure a matching price before checkout.":"Service saved."}</p>}
  </form>
 </details>;
}
function PlanEditor({plan,enabled,onSaved}:{plan:Plan;enabled:boolean;onSaved:()=>void}){
 const save=useMutation({mutationFn:async(f:FormData)=>saveAdminPlanFn({headers:await getConsoleAuthHeaders(),data:{slug:plan.slug as "spark"|"director"|"studio",name:value(f,"name"),priceCents:value(f,"price")?cents(value(f,"price")):null,tagline:value(f,"tagline"),features:value(f,"features").split("\n").map(s=>s.trim()).filter(Boolean),featured:f.has("featured"),sortOrder:Number(value(f,"order"))}}),onSuccess:onSaved});
 return <details className="rounded-xl border border-border bg-background p-3"><summary className="cursor-pointer font-medium text-sm">{plan.name} · {plan.priceCents===null?"Custom":"$"+(plan.priceCents/100).toFixed(2)+"/mo"}</summary>
  <form onSubmit={e=>{e.preventDefault();save.mutate(new FormData(e.currentTarget));}} className="mt-3 space-y-3"><fieldset disabled={!enabled||save.isPending} className="grid gap-3 sm:grid-cols-2 disabled:opacity-70">
   <TextField name="name" label="Public plan name" initial={plan.name}/><TextField name="price" label="Monthly USD (blank for custom)" initial={plan.priceCents===null?"":(plan.priceCents/100).toFixed(2)} required={false}/>
   <TextField name="tagline" label="Tagline" initial={plan.tagline} required={false}/><TextField name="order" label="Display order" initial={plan.sortOrder} type="number"/>
   <label className="text-xs sm:col-span-2">Public features (one per line)<textarea name="features" rows={4} defaultValue={plan.features.join("\n")} className={field}/></label>
   <label className="flex items-center gap-2 text-sm"><input name="featured" type="checkbox" defaultChecked={plan.featured}/>Featured plan</label><button className={action}>Save plan</button>
  </fieldset>{save.isError&&<p role="alert" className="text-xs text-destructive">{save.error.message}</p>}{save.isSuccess&&<p role="status" className="text-xs text-primary">Public plan details saved.</p>}</form>
 </details>;
}
function CustomerAccessEditor(){
 const save=useMutation({mutationFn:async(f:FormData)=>saveCustomerAccessFn({headers:await getConsoleAuthHeaders(),data:{userId:value(f,"user"),planSlug:value(f,"plan") as "spark"|"director"|"studio",days:Number(value(f,"days")),reason:value(f,"reason"),revoke:value(f,"action")==="revoke"}})});
 return <details className="rounded-xl border border-border p-3"><summary className="cursor-pointer font-semibold">Manage customer access</summary><form onSubmit={e=>{e.preventDefault();save.mutate(new FormData(e.currentTarget));}} className="mt-3 space-y-3">
 <p className="text-xs text-muted-foreground">Manual access is for authorized trials or managed customers. It does not record a payment or grant generation credits.</p>
 <TextField name="user" label="Customer account ID" initial=""/>
 <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs">Plan<select name="plan" className={field}><option value="spark">Spark</option><option value="director">Director</option><option value="studio">Studio</option></select></label><TextField name="days" label="Access duration in days (1–365)" initial={30} type="number"/></div>
 <TextField name="reason" label="Reason for this change" initial=""/>
 <label className="text-xs">Action<select name="action" className={field}><option value="grant">Grant / update access</option><option value="revoke">Revoke premium access</option></select></label>
 <button disabled={save.isPending} className={action}>Save access change</button>
 {save.isSuccess&&<p role="status" className="text-sm text-primary">Customer access updated.</p>}{save.isError&&<p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
 </form></details>;
}
export function AdminSettingsPanel(){
 const qc=useQueryClient();const [open,setOpen]=useState(false);
 const query=useQuery({queryKey:["admin-settings"],queryFn:async()=>getAdminSettingsFn({headers:await getConsoleAuthHeaders()}),enabled:open});
 const refresh=()=>{void Promise.all([qc.invalidateQueries({queryKey:["admin-settings"]}),qc.invalidateQueries({queryKey:["console-pipeline"]}),qc.invalidateQueries({queryKey:["console-header"]}),qc.invalidateQueries({queryKey:["plans"]}),qc.invalidateQueries({queryKey:["console-dashboard"]})]);};
 const save=useMutation({mutationFn:async(f:FormData)=>saveAdminWorkspaceFn({headers:await getConsoleAuthHeaders(),data:{name:value(f,"name"),dailyDemoQuota:Number(value(f,"demos")),dailySendCap:Number(value(f,"sends")),revenueTargetCents:cents(value(f,"target"))}}),onSuccess:refresh});
 const d=query.data;
 return <section id="business-settings" className="scroll-mt-28 rounded-2xl border border-border bg-card p-5 space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="eyebrow">— Owner controls</p><h3 className="font-display text-2xl">Business settings & pricing</h3></div><button type="button" onClick={()=>setOpen(v=>!v)} className="rounded-full border border-border px-4 py-2 text-xs">{open?"Close settings":"Manage business"}</button></div><p className="text-sm text-muted-foreground">Change your commercial catalogue, public plan copy and daily limits without editing code.</p>
 {open&&<>{query.isPending&&<p role="status">Loading settings…</p>}{query.isError&&<p role="alert" className="text-destructive text-sm">{query.error.message}</p>}{d&&<>
  <form key={JSON.stringify(d.workspace)} onSubmit={e=>{e.preventDefault();save.mutate(new FormData(e.currentTarget));}} className="rounded-xl border border-border p-3 space-y-3"><h4 className="font-semibold">Daily operations</h4><div className="grid gap-3 sm:grid-cols-3"><TextField name="name" label="Workspace name" initial={d.workspace.name}/><TextField name="target" label="Monthly revenue goal (USD)" initial={(d.workspace.revenueTargetCents/100).toFixed(2)}/><TextField name="demos" label="Daily demo cap (1–5)" initial={d.workspace.dailyDemoQuota} type="number"/><TextField name="sends" label="Daily send cap (1–20)" initial={d.workspace.dailySendCap} type="number"/></div><p className="text-xs text-muted-foreground">Timezone: {d.workspace.timezone}. Daily limits remain bounded by the current safety policy.</p><button disabled={save.isPending} className={action}>Save daily settings</button>{save.isError&&<p role="alert" className="text-xs text-destructive">{save.error.message}</p>}{save.isSuccess&&<p role="status" className="text-xs text-primary">Saved.</p>}</form>
  {!d.canEditCatalogue&&<p className="rounded-lg border border-border p-3 text-sm">The catalogue is shared across the platform. Set TRINITY_PLATFORM_OWNER_USER_ID to your authenticated owner user ID in server secrets to enable global pricing edits.</p>}
  {d.canEditCatalogue&&<CustomerAccessEditor/>}
  <h4 className="font-semibold">Agency services</h4><OfferEditor enabled={d.canEditCatalogue} onSaved={refresh}/>{d.offers.map(o=><OfferEditor key={JSON.stringify(o)} offer={o} enabled={d.canEditCatalogue} onSaved={refresh}/>)}
  <h4 className="font-semibold">Customer plans</h4><p className="text-xs text-muted-foreground">These edits update published pricing and descriptions, not Stripe subscription billing or entitlement policy.</p>{d.plans.map(p=><PlanEditor key={JSON.stringify(p)} plan={p} enabled={d.canEditCatalogue} onSaved={refresh}/>)}
 </>}</>}
 </section>;
}
