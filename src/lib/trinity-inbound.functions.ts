import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";

async function ownerHq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Select your private HQ workspace first.");
  return ctx;
}

export const getInboundSalesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await ownerHq();
  const { data, error } = await ctx.db
    .from("trinity_inbound_sales")
    .select(
      "id,topic,attribution,status,created_at,owner_note,support_inquiries(name,email,message)",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", "new")
    .order("created_at")
    .limit(30);
  if (error) throw new Error("Enquiry inbox unavailable");
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        topic: z.string(),
        attribution: z.record(z.string(), z.unknown()),
        status: z.string(),
        created_at: z.string(),
        owner_note: z.string().nullable(),
        support_inquiries: z.object({ name: z.string(), email: z.string(), message: z.string() }),
      }),
    )
    .parse(data ?? []);
});

export const reviewInboundSalesFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ id: z.string().uuid(), note: z.string().trim().min(1).max(2000) }).parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await ownerHq();
    const result = await ctx.db.rpc("review_trinity_inquiry", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_id: data.id,
      p_note: data.note,
    });
    if (result.error || result.data !== true)
      throw new Error("Review not saved. Refresh the inbox.");
    return { reviewed: true };
  });
