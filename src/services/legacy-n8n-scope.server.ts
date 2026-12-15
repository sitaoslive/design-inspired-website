import type { SupabaseClient } from "@supabase/supabase-js";
import { legacyN8nSettings } from "@/domain/legacy-n8n-policy";
import { isDedicatedHqWorkspace } from "@/domain/deployment-readiness";
import { deploymentTarget } from "./deployment-readiness.server";

export async function verifiedHqWorkspace(db: SupabaseClient): Promise<string | null> {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (process.env["TRINITY_DEPLOYMENT_ROLE"] !== "hq" || !owner || !deploymentTarget().ok)
    return null;
  const [binding, workspaces] = await Promise.all([
    db.from("trinity_hq_binding").select("workspace_id").eq("owner_user_id", owner).maybeSingle(),
    db.from("workspaces").select("id").limit(2),
  ]);
  const workspaceId = binding.data?.workspace_id;
  if (
    binding.error ||
    workspaces.error ||
    typeof workspaceId !== "string" ||
    !isDedicatedHqWorkspace(workspaceId, workspaces.data)
  )
    return null;
  const membership = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", owner)
    .eq("role", "owner")
    .maybeSingle();
  if (membership.error || membership.data?.role !== "owner") return null;
  return workspaceId;
}

export async function legacyN8nScope(db: SupabaseClient) {
  const settings = legacyN8nSettings({
    role: process.env["TRINITY_DEPLOYMENT_ROLE"],
    enabled: process.env["TRINITY_LEGACY_N8N_ENABLED"],
    baseUrl: process.env["N8N_BASE_URL"],
    secret: process.env["N8N_HMAC_SECRET"],
  });
  if (!settings) return null;
  const workspaceId = await verifiedHqWorkspace(db);
  return workspaceId ? { ...settings, workspaceId } : null;
}
