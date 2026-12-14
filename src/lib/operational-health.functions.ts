import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { deploymentTarget } from "@/services/deployment-readiness.server";
import { runtimeProjectRef, workerSettings } from "@/services/operational-health.server";

const healthSchema = z.object({
  workers: z.array(
    z.object({
      subsystem: z.string(),
      last_started_at: z.string(),
      last_finished_at: z.string(),
      state: z.enum(["completed", "attention"]),
    }),
  ),
  uncertainCents: z.number().int().nonnegative(),
  uncertainAttempts: z.number().int().nonnegative(),
  pendingMessages: z.number().int().nonnegative(),
  reviewMessages: z.number().int().nonnegative(),
});
export const getOperationalHealthFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  const result = await ctx.db.rpc("get_trinity_operational_health", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
  });
  if (result.error) throw new Error("Operational health unavailable: apply migration 0069");
  const data = healthSchema.parse(result.data);
  const runtimeRef = runtimeProjectRef();
  const expectedRef = process.env["TRINITY_EXPECTED_SUPABASE_PROJECT_REF"] ?? null;
  return {
    runtimeRef,
    expectedRef,
    projectVerified: deploymentTarget().ok,
    workers: workerSettings().map((worker) => {
      const record = data.workers.find((x) => x.subsystem === worker.name);
      return {
        ...worker,
        lastFinished: record?.last_finished_at ?? null,
        healthyTick:
          record?.state === "completed" &&
          Date.now() - Date.parse(record.last_finished_at) < 15 * 60000,
      };
    }),
    uncertainCents: data.uncertainCents,
    uncertainAttempts: data.uncertainAttempts,
    pendingMessages: data.pendingMessages,
    reviewMessages: data.reviewMessages,
  };
});
