import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { isPublicResearchUrl } from "@/services/research.server";

export async function requireProspectOwner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return ctx;
}

export function requirePublicHttpsUrl(value: string): URL {
  const url = isPublicResearchUrl(value);
  if (!url) throw new Error("A valid public HTTPS source URL is required");
  return url;
}

