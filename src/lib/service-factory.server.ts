import { requireWorkspaceMember } from "@/services/supabase-console.server";
async function owner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return ctx;
}
export async function listProjectWorkflow(projectId: string) {
  const ctx = await owner();
  const { data: project, error: projectError } = await ctx.db
    .from("projects")
    .select("status")
    .eq("id", projectId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (projectError || !project) throw new Error("Project unavailable");
  const { data, error } = await ctx.db
    .from("project_service_steps")
    .select(
      "id,step_number,title,role,instructions,planned_minutes,required_deliverable,status,evidence,completed_at",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("project_id", projectId)
    .order("step_number");
  if (error) throw new Error("Production recipe unavailable. Check migration 0041.");
  return {
    status: String(project.status),
    steps: (data ?? []).map((s) => ({
      id: String(s.id),
      number: Number(s.step_number),
      title: String(s.title),
      role: String(s.role),
      instructions: String(s.instructions),
      minutes: Number(s.planned_minutes),
      requiredFile: s.required_deliverable == null ? null : String(s.required_deliverable),
      status: String(s.status),
      evidence: String(s.evidence ?? ""),
    })),
  };
}
export async function completeProjectWorkflowStep(stepId: string, note: string) {
  const ctx = await owner();
  const { data, error } = await ctx.db.rpc("complete_project_service_step", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_step: stepId,
    p_note: note,
  });
  if (error || data !== true)
    throw new Error(
      error?.message.includes("required_file_missing")
        ? "Save the required private deliverable first."
        : error?.message.includes("previous_steps_required")
          ? "Complete earlier steps first."
          : "Completion not confirmed. Refresh and check the production stage.",
    );
  return { ok: true };
}
