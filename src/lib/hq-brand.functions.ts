import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { knowledgeFactsSchema } from "@/domain/brand-knowledge";
import { getHqBinding } from "@/services/trinity-growth.server";

export const readHqBrandFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  const binding = await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId);
  if (binding !== "bound") throw new Error("Bind Trinity HQ first");
  const { data, error } = await ctx.db
    .from("brand_knowledge_versions")
    .select("revision,facts")
    .eq("user_id", ctx.userId)
    .eq("brand_key", "primary")
    .order("revision", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Brand knowledge unavailable");
  const primary = await ctx.db
    .from("brand_dna")
    .select("user_id")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (primary.error) throw new Error("Primary Brand DNA unavailable");
  return {
    primaryReady: Boolean(primary.data),
    revision: Number(data?.revision ?? 0),
    facts: data ? knowledgeFactsSchema.parse(data.facts) : [],
  };
});

export const saveHqBrandFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        revision: z.number().int().nonnegative(),
        facts: knowledgeFactsSchema,
        confirmed: z.literal(true),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await requirePlatformOwner();
    if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
      throw new Error("Bind Trinity HQ first");
    const { data: revision, error } = await ctx.db.rpc("save_brand_knowledge", {
      p_user: ctx.userId,
      p_brand: null,
      p_revision: data.revision,
      p_facts: data.facts,
    });
    if (error || !Number.isInteger(revision))
      throw new Error("Brand knowledge changed or could not be saved. Reload first.");
    return { revision: Number(revision) };
  });
