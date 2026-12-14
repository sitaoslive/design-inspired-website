import { getRequest } from "@tanstack/react-start/server";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

export async function toggleProjectTimeLog(
  projectId: string,
  action: "start" | "stop",
): Promise<{ ok: boolean }> {
  const ctx = await requireWorkspaceMember();
  const { data: project, error: projectError } = await ctx.db
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (projectError || !project) throw new Error("Project unavailable");
  if (action === "start") {
    const { error } = await ctx.db.from("project_time_logs").insert({
      workspace_id: ctx.workspaceId,
      project_id: projectId,
      user_id: ctx.userId,
    });
    if (error) throw new Error(error.message);
  } else {
    const { data: openLog } = await ctx.db
      .from("project_time_logs")
      .select("id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("project_id", projectId)
      .eq("user_id", ctx.userId)
      .is("ended_at", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (openLog) {
      await ctx.db
        .from("project_time_logs")
        .update({ ended_at: new Date().toISOString() })
        .eq("id", String(openLog.id));
    }
  }
  return { ok: true };
}

export async function generateProjectPortalLink(
  projectId: string,
  origin: string,
): Promise<{ portalUrl: string }> {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required to create client links");
  const requestOrigin = getRequest()?.url;
  const trustedOrigin = process.env["TRINITY_PUBLIC_ORIGIN"] || requestOrigin;
  if (!trustedOrigin || new URL(trustedOrigin).origin !== new URL(origin).origin)
    throw new Error("Portal origin does not match the configured application URL");
  const appOrigin = new URL(trustedOrigin).origin;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
  const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await ctx.db
    .from("projects")
    .update({
      portal_token_hash: tokenHash,
      portal_token_expires_at: expiresAt,
    })
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId)
    .select("id")
    .maybeSingle();

  if (error || !data) throw new Error("Project unavailable");
  return { portalUrl: `${appOrigin}/portal/${rawToken}` };
}
