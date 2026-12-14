import { createServerFn } from "@tanstack/react-start";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { indexNextMemory, semanticMemoryEnabled } from "@/services/semantic-memory.server";
import { checkRateLimitEdge } from "./rate-limit.server";

export const semanticMemoryStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") return { enabled: false, indexed: 0 };
  if (!semanticMemoryEnabled()) return { enabled: false, indexed: 0 };
  const r = await ctx.db
    .from("trinity_memory_vectors")
    .select("entry_id", { count: "exact", head: true })
    .eq("workspace_id", ctx.workspaceId);
  if (r.error) throw new Error("Apply migration 0066");
  return { enabled: true, indexed: r.count ?? 0 };
});
export const indexSemanticMemoryFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner required");
  if (!(await checkRateLimitEdge(ctx.db, "semantic-index:" + ctx.workspaceId, 2)).allowed)
    throw new Error("Indexing limit reached");
  return indexNextMemory(ctx.db, ctx.workspaceId, ctx.userId);
});
