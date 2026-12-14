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
      "id,topic,attribution,status,created_at,owner_note,prospect_id,deal_id,support_inquiries(name,email,message)",
    )
    .eq("workspace_id", ctx.workspaceId)
    .in("status", ["new", "reviewed"])
    .order("created_at")
    .limit(30);
  if (error) throw new Error("Enquiry inbox unavailable");
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        topic: z.string(),
        attribution: z.record(z.string(), z.string()),
        status: z.string(),
        created_at: z.string(),
        owner_note: z.string().nullable(),
        prospect_id: z.string().uuid().nullable(),
        deal_id: z.string().uuid().nullable(),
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

export const promoteInboundSalesFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        id: z.string().uuid(),
        company: z.string().trim().min(1).max(200),
        domain: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/)
          .max(253),
        segment: z.enum(["ecommerce", "local_premium", "launch_startup", "agency", "saas"]),
        offer: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const ctx = await ownerHq();
    const origin = new URL(process.env["TRINITY_PUBLIC_ORIGIN"] ?? "");
    if (origin.protocol !== "https:" || origin.username || origin.password)
      throw new Error("Trusted public origin required");
    const result = await ctx.db.rpc("promote_trinity_inquiry", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_id: data.id,
      p_company: data.company,
      p_domain: data.domain,
      p_segment: data.segment,
      p_offer: data.offer,
      p_source_url: origin.origin + "/contact",
    });
    if (result.error || typeof result.data !== "string")
      throw new Error(
        "Could not move enquiry. Check existing prospects, suppression, domain and offer eligibility.",
      );
    return { prospectId: result.data };
  });
export const linkInboundDealFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z.object({ id: z.string().uuid(), dealId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data }) => {
    const ctx = await ownerHq();
    const result = await ctx.db.rpc("link_trinity_inquiry_deal", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_id: data.id,
      p_deal: data.dealId,
    });
    if (result.error || result.data !== true)
      throw new Error("Attribution not saved. Select a deal for this prospect.");
    return { saved: true };
  });
export const listInboundSalesOptionsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await ownerHq();
  const [offers, deals] = await Promise.all([
    ctx.db.from("offers").select("code,name,segment").eq("active", true).order("name").limit(100),
    ctx.db
      .from("deals")
      .select("id,prospect_id,offer_code,stage")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (offers.error || deals.error) throw new Error("Sales options unavailable");
  return {
    offers: z
      .array(z.object({ code: z.string(), name: z.string(), segment: z.string() }))
      .parse(offers.data ?? []),
    deals: z
      .array(
        z.object({
          id: z.string().uuid(),
          prospect_id: z.string().uuid(),
          offer_code: z.string(),
          stage: z.string(),
        }),
      )
      .parse(deals.data ?? []),
  };
});
