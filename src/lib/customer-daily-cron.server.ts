import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { getConsoleAdminClient } from "@/services/supabase-console.server";

export async function runCustomerDailyCron(request: Request): Promise<Response> {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const unauthorized = await authenticateCronRequest(request);
  if (unauthorized) return unauthorized;
  const { data, error } = await getConsoleAdminClient().rpc("run_due_customer_business_reviews");
  if (error) return Response.json({ ok: false }, { status: 503 });
  return Response.json({ ok: true, result: data }, { headers: { "Cache-Control": "no-store" } });
}
