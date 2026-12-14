import {requireBrandCustomer} from "./customer-brands.server";
import {getRequest} from "@tanstack/react-start/server";
import {z} from "zod";
function appOrigin(){const origin=new URL(process.env["TRINITY_PUBLIC_ORIGIN"]??getRequest()?.url??"https://invalid.invalid");if(origin.protocol!=="https:"&&origin.hostname!=="localhost")throw new Error("Configure HTTPS application origin");return origin.origin;}
async function stripe(path:string,params?:URLSearchParams,key?:string){
 const secret=process.env["STRIPE_SECRET_KEY"];
 if(!secret)throw new Error("Billing not configured");
 const response=await fetch("https://api.stripe.com/v1/"+path,{method:params?"POST":"GET",headers:{Authorization:"Bearer "+secret,...(params?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(key?{"Idempotency-Key":key}:{})},...(params?{body:params.toString()}:{}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error("Stripe request not confirmed");
 return await response.json();
}
const checkoutResult=z.object({id:z.string().startsWith("cs_"),url:z.string().url().refine(v=>new URL(v).hostname==="checkout.stripe.com"&&new URL(v).protocol==="https:")});
export async function getCustomerBilling(){
 const {db,userId}=await requireBrandCustomer();
 const [plans,contract,access,balance]=await Promise.all([db.from("plans").select("slug,name,monthly_price_cents,monthly_credits,catalogue_revision,checkout_enabled").order("sort_order"),db.from("customer_billing_contracts").select("id,plan_slug,status,paid_through,price_cents,monthly_credits,stripe_customer_id,created_at").eq("user_id",userId).order("created_at",{ascending:false}).limit(1).maybeSingle(),db.rpc("effective_customer_plan",{p_user:userId}),db.rpc("customer_credit_balance",{p_user:userId})]);
 if(plans.error||contract.error||access.error||balance.error)throw new Error("Billing information unavailable. Check migration 0039.");
 const c=contract.data;
 return {enabled:process.env["TRINITY_ENABLE_CUSTOMER_CHECKOUT"]==="true"&&!!process.env["STRIPE_SECRET_KEY"],plans:(plans.data??[]).map(p=>({slug:String(p.slug),name:String(p.name),priceCents:p.monthly_price_cents==null?null:Number(p.monthly_price_cents),credits:Number(p.monthly_credits),revision:Number(p.catalogue_revision),enabled:p.checkout_enabled===true})),contract:c?{planSlug:String(c.plan_slug),status:String(c.status),paidThrough:c.paid_through?String(c.paid_through):null,priceCents:Number(c.price_cents),credits:Number(c.monthly_credits),canManage:!!c.stripe_customer_id}:null,accessPlan:String(access.data),balance:Number(balance.data)};
}
export async function startCustomerCheckout(input:{planSlug:string;revision:number}){
 const {db,userId}=await requireBrandCustomer();
 if(process.env["TRINITY_ENABLE_CUSTOMER_CHECKOUT"]!=="true")throw new Error("Customer checkout is not enabled");
 const {data:c,error}=await db.rpc("prepare_customer_checkout",{p_user:userId,p_plan:input.planSlug,p_revision:input.revision});
 if(error||!c)throw new Error("Plan unavailable or existing checkout/subscription needs resolution.");
 if(c.session_id&&c.checkout_url)return {url:checkoutResult.parse({id:c.session_id,url:c.checkout_url}).url};
 const price=z.object({active:z.literal(true),currency:z.literal("usd"),unit_amount:z.number().int(),type:z.literal("recurring"),recurring:z.object({interval:z.literal("month"),interval_count:z.literal(1)})}).parse(await stripe("prices/"+encodeURIComponent(String(c.price_id))));
 if(price.unit_amount!==c.price_cents)throw new Error("Configured Stripe price does not match the plan. Contact support.");
 const origin=appOrigin(),params=new URLSearchParams({mode:"subscription","line_items[0][price]":String(c.price_id),"line_items[0][quantity]":"1",success_url:origin+"/account",cancel_url:origin+"/account","metadata[trinity_customer_contract]":String(c.id),"subscription_data[metadata][trinity_customer_contract]":String(c.id),client_reference_id:userId});
 const session=checkoutResult.parse(await stripe("checkout/sessions",params,"trinity-customer-"+String(c.id)));
 const {data:saved,error:saveError}=await db.from("customer_billing_contracts").update({session_id:session.id,checkout_url:session.url}).eq("id",c.id).eq("user_id",userId).eq("status","pending").select("id").maybeSingle();
 if(saveError||!saved)throw new Error("Checkout link not confirmed. Retry the same plan; do not create another payment.");
 return {url:session.url};
}
export async function openCustomerBillingPortal(){
 const {db,userId}=await requireBrandCustomer();
 const {data,error}=await db.from("customer_billing_contracts").select("stripe_customer_id").eq("user_id",userId).not("stripe_customer_id","is",null).order("created_at",{ascending:false}).limit(1).maybeSingle();
 if(error||!data?.stripe_customer_id)throw new Error("No billing customer found");
 const result=z.object({url:z.string().url().refine(v=>new URL(v).hostname==="billing.stripe.com"&&new URL(v).protocol==="https:")}).parse(await stripe("billing_portal/sessions",new URLSearchParams({customer:String(data.stripe_customer_id),return_url:appOrigin()+"/account"})));
 return result;
}
