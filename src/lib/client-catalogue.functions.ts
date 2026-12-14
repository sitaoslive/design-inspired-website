import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireCustomerUserId } from "./customer-auth.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";
import { productFields, productRow } from "@/domain/client-catalogue";

export const getClientCatalogueFn = createServerFn({ method: "GET" }).handler(async () => {
  const customer = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const agents = await db
    .from("trinity_hosted_agents")
    .select("id,name")
    .eq("customer_id", customer)
    .in("state", ["draft", "active"])
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(30);
  if (agents.error) throw new Error("Business catalogue unavailable");
  return Promise.all(
    z
      .array(z.object({ id: z.string().uuid(), name: z.string() }))
      .parse(agents.data ?? [])
      .map(async (agent) => {
        const products = await db
          .from("trinity_client_products")
          .select("id,sku,title,details,currency,price_minor,stock,state,revision")
          .eq("agent_id", agent.id)
          .eq("customer_id", customer)
          .order("sku")
          .limit(100);
        if (products.error) throw new Error("Product list unavailable");
        return { ...agent, products: z.array(productRow).parse(products.data ?? []) };
      }),
  );
});
export const saveClientProductFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    productFields
      .extend({ agentId: z.string().uuid(), revision: z.number().int().min(0).max(1000000000) })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const customer = await requireCustomerUserId();
    const r = await getConsoleAdminClient().rpc("save_trinity_client_product", {
      p_customer: customer,
      p_agent: data.agentId,
      p_sku: data.sku,
      p_revision: data.revision,
      p_title: data.title,
      p_details: data.details,
      p_currency: data.currency,
      p_price: data.priceMinor,
      p_stock: data.stock,
      p_state: data.state,
    });
    if (r.error)
      throw new Error(
        "Product not saved. Refresh the catalogue and check the SKU, version, access and product limit.",
      );
    return z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).parse(r.data);
  });
