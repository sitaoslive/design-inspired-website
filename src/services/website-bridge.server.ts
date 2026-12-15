import { z } from "zod";
import { cleanAttribution } from "@/domain/inbound-attribution";
import { websiteBridgeSchema, websiteBridgeEnabled } from "@/domain/website-bridge";
import { verifyHmac } from "@/lib/hmac";
import { readBoundedRequestText } from "@/lib/http.server";
import { deploymentTarget } from "./deployment-readiness.server";
import { verifiedHqWorkspace } from "./legacy-n8n-scope.server";
import { getConsoleAdminClient } from "./supabase-console.server";

function reply(status: number, body: Record<string, string | boolean>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handleWebsiteBridge(request: Request) {
  if (request.method !== "POST") return reply(405, { ok: false, code: "method_not_allowed" });
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  const secret = process.env["TRINITY_AD_BRIDGE_SECRET"];
  if (
    !websiteBridgeEnabled({ enabled: process.env["TRINITY_AD_BRIDGE_ENABLED"], secret, owner }) ||
    process.env["TRINITY_DEPLOYMENT_ROLE"] !== "hq" ||
    !owner ||
    !secret ||
    !deploymentTarget().ok
  )
    return reply(503, { ok: false, code: "bridge_disabled_or_unconfigured" });
  try {
    const raw = await readBoundedRequestText(request, 32000);
    if (raw === null) return reply(413, { ok: false, code: "payload_too_large" });
    if (!(await verifyHmac(request.headers.get("x-trinity-signature"), raw, secret)))
      return reply(401, { ok: false, code: "bad_signature" });
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      return reply(400, { ok: false, code: "invalid_json" });
    }
    const parsed = websiteBridgeSchema.safeParse(decoded);
    if (!parsed.success) return reply(400, { ok: false, code: "invalid_input" });
    const data = parsed.data;
    const db = getConsoleAdminClient();
    if (!(await verifiedHqWorkspace(db)))
      return reply(503, { ok: false, code: "private_hq_not_verified" });
    const result = await db.rpc("capture_trinity_inquiry", {
      p_owner: owner,
      p_request: data.requestId,
      p_name: data.name,
      p_email: data.email,
      p_topic: data.topic,
      p_message: data.message,
      p_attribution: cleanAttribution(data.attribution),
    });
    if (result.error || !z.string().uuid().safeParse(result.data).success)
      return reply(503, { ok: false, code: "capture_unconfirmed" });
    return reply(200, { ok: true, requestId: data.requestId });
  } catch {
    return reply(503, { ok: false, code: "bridge_unavailable" });
  }
}
