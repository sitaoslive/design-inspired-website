import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { verifiedHqWorkspace } from "@/services/legacy-n8n-scope.server";

// The personal assistant is not a customer-facing hosted agent.
export async function requireTrinityOwner() {
  const ctx = await requireWorkspaceMember();
  if (
    ctx.role !== "owner" ||
    ctx.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
    (await verifiedHqWorkspace(ctx.db)) !== ctx.workspaceId
  )
    throw new Error("TRINITY requires the verified private HQ owner and workspace");
  return ctx;
}
