import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { acquisitionRowsSchema } from "@/domain/acquisition";
import type { z } from "zod";
import { decodeBase64, hasBytePrefix, readAscii } from "./base64.server";
async function owner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return ctx;
}
export async function importAcquisition(input: {
  requestId: string;
  rows: z.infer<typeof acquisitionRowsSchema>;
}) {
  const ctx = await owner();
  const { data, error } = await ctx.db.rpc("import_acquisition_evidence", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_request: input.requestId,
    p_rows: input.rows,
  });
  if (error || !data)
    throw new Error(
      "Import not confirmed. Check active offer codes, evidence, and migration 0040.",
    );
  return {
    added: Number(data.added),
    qualified: Number(data.qualified),
    skipped: Number(data.skipped),
  };
}
export async function queueAcquisition(prospectId?: string) {
  const ctx = await owner();
  const { data, error } = await ctx.db.rpc("queue_acquisition_demos", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_limit: prospectId ? 1 : 5,
    p_prospect: prospectId ?? null,
  });
  if (error || !data) throw new Error("Could not prepare eligible demo jobs");
  return {
    queuedCount: Number(data.queued),
    jobId: typeof data.jobId === "string" ? data.jobId : null,
  };
}
export async function listAcquisition() {
  const ctx = await owner();
  const [offers, demos] = await Promise.all([
    ctx.db
      .from("offers")
      .select("code,name,segment,estimated_internal_cost_cents,price_usd_cents")
      .eq("active", true),
    ctx.db
      .from("demos")
      .select("id,prospect_id,prospects(company_name),generation_input")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "queued")
      .order("created_at")
      .limit(50),
  ]);
  if (offers.error || demos.error) throw new Error("Acquisition queue unavailable");
  return {
    offers: (offers.data ?? []).map((o) => ({
      code: String(o.code),
      name: String(o.name),
      segment: String(o.segment),
      profitable:
        o.estimated_internal_cost_cents != null &&
        o.estimated_internal_cost_cents < o.price_usd_cents,
    })),
    demos: (demos.data ?? [])
      .filter((d) => d.generation_input?.source === "internal_acquisition")
      .map((d) => {
        const prospect = d.prospects;
        const companyName =
          prospect &&
          typeof prospect === "object" &&
          "company_name" in prospect &&
          typeof prospect.company_name === "string"
            ? prospect.company_name
            : String(d.prospect_id);
        return { id: String(d.id), company: companyName };
      }),
  };
}
export async function uploadAcquisitionDemo(input: {
  demoId: string;
  mime: "image/png" | "image/jpeg" | "image/webp" | "video/mp4";
  base64: string;
  score: number;
}) {
  const ctx = await owner();
  const { data: demo, error } = await ctx.db
    .from("demos")
    .select("id,status,generation_input")
    .eq("id", input.demoId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (
    error ||
    !demo ||
    demo.status !== "queued" ||
    demo.generation_input?.source !== "internal_acquisition"
  )
    throw new Error("Demo unavailable");
  const bytes = decodeBase64(input.base64, 5 * 1024 * 1024);
  const ext =
    input.mime === "image/png" && hasBytePrefix(bytes, [137, 80, 78, 71, 13, 10, 26, 10])
      ? "png"
      : input.mime === "image/jpeg" && hasBytePrefix(bytes, [255, 216, 255])
        ? "jpg"
        : input.mime === "image/webp" &&
            readAscii(bytes, 0, 4) === "RIFF" &&
            readAscii(bytes, 8, 12) === "WEBP"
          ? "webp"
          : input.mime === "video/mp4" && readAscii(bytes, 4, 8) === "ftyp"
            ? "mp4"
            : null;
  if (!ext) throw new Error("Unsupported file content");
  const path = ctx.workspaceId + "/" + input.demoId + "/" + crypto.randomUUID() + "." + ext;
  const { error: uploadError } = await ctx.db.storage
    .from("demos")
    .upload(path, bytes, { contentType: input.mime, upsert: false });
  if (uploadError) throw new Error("Private demo upload failed");
  const { data, error: finish } = await ctx.db.rpc("complete_acquisition_demo", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_demo: input.demoId,
    p_path: path,
    p_score: input.score,
  });
  if (finish || data !== true)
    throw new Error(
      "Demo completion not confirmed. Refresh before retrying. The file remains private.",
    );
  return { ok: true };
}
