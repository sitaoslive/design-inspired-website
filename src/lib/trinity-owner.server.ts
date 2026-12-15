import { isTrinityOwner } from "@/domain/trinity-assistant";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { verifiedHqWorkspace } from "@/services/legacy-n8n-scope.server";

// The personal assistant is not a customer-facing hosted agent.
export async function requireTrinityOwner() {
  const ctx = await requireWorkspaceMember();
  if (
    !isTrinityOwner({
      role: ctx.role,
      userId: ctx.userId,
      configuredOwner: process.env["TRINITY_PLATFORM_OWNER_USER_ID"],
      workspaceId: ctx.workspaceId,
      verifiedWorkspace: await verifiedHqWorkspace(ctx.db),
    })
  )
    throw new Error("TRINITY requires the verified private HQ owner and workspace");
  return ctx;
}
