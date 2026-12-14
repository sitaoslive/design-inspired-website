import { createServerFn } from "@tanstack/react-start";
import { requirePlatformOwner } from "./admin-settings.server";
import { getHqBinding } from "@/services/trinity-growth.server";
import {
  readInstagramSnapshot,
  refreshInstagramInsights,
} from "@/services/instagram-insights.server";

async function requireHq() {
  const ctx = await requirePlatformOwner();
  if ((await getHqBinding(ctx.db, ctx.workspaceId, ctx.userId)) !== "bound")
    throw new Error("Private HQ required");
  return ctx;
}

export const getInstagramInsightsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireHq();
  return readInstagramSnapshot(ctx.db, ctx.workspaceId);
});

export const refreshInstagramInsightsFn = createServerFn({ method: "POST" }).handler(async () => {
  await requireHq();
  return refreshInstagramInsights(true);
});
