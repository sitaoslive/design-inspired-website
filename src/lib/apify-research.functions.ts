import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { checkRateLimitEdge } from "./rate-limit.server";
import { researchQuerySchema, researchPurposeSchema } from "@/domain/apify-research";
import {
  checkApifyConnection,
  listApifyResearch,
  queueApifyResearch,
} from "@/services/apify-research.server";

export const listApifyResearchFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  return listApifyResearch(ctx.db, ctx.workspaceId, ctx.userId);
});
export const checkApifyConnectionFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await requirePlatformOwner();
  if (!(await checkRateLimitEdge(ctx.db, "apify-health:" + ctx.workspaceId, 3)).allowed)
    throw new Error("Connection check rate limit");
  return checkApifyConnection();
});
export const queueApifyResearchFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        query: researchQuerySchema,
        purpose: researchPurposeSchema,
        limit: z.number().int().min(1).max(20),
        approvedCents: z.number().int().min(1).max(100),
        confirmed: z.literal(true),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await requirePlatformOwner();
    if (!(await checkRateLimitEdge(ctx.db, "apify-research:" + ctx.workspaceId, 3)).allowed)
      throw new Error("Research rate limit");
    return queueApifyResearch({
      ...data,
      db: ctx.db,
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
    });
  });
