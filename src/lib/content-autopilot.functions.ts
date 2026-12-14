import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import { dailyContentSchema } from "@/domain/content-autopilot";
import { prepareDailyContent } from "@/services/content-autopilot.server";
import { checkRateLimitEdge } from "./rate-limit.server";

async function hq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}
export const listDailyContentFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await hq();
  const r = await ctx.db
    .from("trinity_content_plans")
    .select("id,plan_date,state,plan,graph_id")
    .eq("workspace_id", ctx.workspaceId)
    .order("plan_date", { ascending: false })
    .limit(7);
  if (r.error) throw new Error("Content autopilot unavailable. Apply migration 0067.");
  return {
    enabled: process.env["TRINITY_CONTENT_AUTOPILOT_ENABLED"] === "true",
    plans: z
      .array(
        z.object({
          id: z.string().uuid(),
          plan_date: z.string(),
          state: z.string(),
          plan: dailyContentSchema.nullable(),
          graph_id: z.string().uuid().nullable(),
        }),
      )
      .parse(r.data ?? []),
  };
});
export const prepareDailyContentFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await hq();
  if (!(await checkRateLimitEdge(ctx.db, "content-plan:" + ctx.workspaceId, 2)).allowed)
    throw new Error("Request limit reached");
  return prepareDailyContent();
});
export const requestDailyRenderFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z.object({ id: z.string().uuid(), maxCents: z.number().int().min(1).max(10000) }).parse(data),
  )
  .handler(async ({ data }) => {
    const ctx = await hq();
    if (!process.env["LTX_STUDIO_API_KEY"])
      throw new Error("Connect LTX before requesting a render");
    const r = await ctx.db.rpc("request_trinity_content_render", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_id: data.id,
      p_max_cents: data.maxCents,
    });
    if (r.error) throw new Error("Render request not created. Check approval budget.");
    return z.object({ graphId: z.string().uuid(), status: z.string() }).parse(r.data);
  });
