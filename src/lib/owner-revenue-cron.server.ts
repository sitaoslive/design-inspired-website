import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { getConsoleAdminClient } from "@/services/supabase-console.server";

export async function runOwnerRevenueCron(request: Request): Promise<Response> {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const unauthorized = await authenticateCronRequest(request);
  if (unauthorized) return unauthorized;
  if (process.env["TRINITY_ENABLE_OWNER_REVENUE_PILOT"] !== "true")
    return Response.json({ ok: true, status: "paused" });
  const r = await getConsoleAdminClient().rpc("run_due_owner_revenue_pilots");
  if (r.error) return Response.json({ ok: false }, { status: 503 });
  return Response.json({ ok: true, result: r.data }, { headers: { "Cache-Control": "no-store" } });
}
