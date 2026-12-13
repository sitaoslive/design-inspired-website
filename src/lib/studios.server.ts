import { getRequest } from "@tanstack/react-start/server";
import { getConsoleAdminClient, isMissingTableError } from "@/services/supabase-console.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import {
  createProductionBible,
  evaluateDeterministicAssetQuality,
  regenerateSingleBibleScene,
  type VisualIdentitySpec,
} from "@/services/continuity.server";
import { mapCustomerModeToRouting, type CustomerQualityMode } from "@/domain/ai-router";
import { sendTelegramAlert } from "@/services/telegram.server";
import { getStudioCreditCost } from "./studio-pricing";

export interface BrandDnaRow {
  brand_name: string;
  audience: string;
  tone: string;
  colors: string;
  visual_style: string;
  references_notes: string;
}

export interface StudioAssetRow {
  id: string;
  studio: string;
  title: string;
  asset_type: "text" | "image" | "video" | "audio" | "model_3d" | "sitemap";
  content_text: string | null;
  created_at: string;
}

const PLAN_DEFAULT_CREDITS: Record<string, number> = {
  spark: 50,
  director: 150,
  studio: 500,
};

async function requireCustomerUserId(): Promise<string> {
  const request = getRequest();
  const authHeader = request?.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Please sign in first");
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const db = getConsoleAdminClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) {
    throw new Error("Invalid session");
  }
  return data.user.id;
}

export async function getCustomerWorkspaceExtras(): Promise<{
  brandDna: BrandDnaRow | null;
  creditsBalance: number;
  assets: StudioAssetRow[];
}> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();

  const [{ data: dna, error: dnaErr }, { data: ledger }, { data: planSel }, { data: assets }] =
    await Promise.all([
      db.from("brand_dna").select("*").eq("user_id", userId).maybeSingle(),
      db.from("credit_ledger").select("delta").eq("user_id", userId),
      db.from("plan_selections").select("plan_slug").eq("user_id", userId).maybeSingle(),
      db
        .from("studio_assets")
        .select("id, studio, title, asset_type, content_text, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (dnaErr && isMissingTableError(dnaErr)) {
    return { brandDna: null, creditsBalance: 10, assets: [] };
  }

  const ledgerRows = ledger ?? [];
  let creditsBalance = 0;
  if (ledgerRows.length > 0) {
    for (const r of ledgerRows) {
      creditsBalance += Number(r.delta ?? 0);
    }
  } else {
    const slug = typeof planSel?.plan_slug === "string" ? planSel.plan_slug : "";
    creditsBalance = PLAN_DEFAULT_CREDITS[slug] ?? 10;
  }

  const brandDna: BrandDnaRow | null = dna
    ? {
        brand_name: String(dna.brand_name ?? ""),
        audience: String(dna.audience ?? ""),
        tone: String(dna.tone ?? ""),
        colors: String(dna.colors ?? ""),
        visual_style: String(dna.visual_style ?? ""),
        references_notes: String(dna.references_notes ?? ""),
      }
    : null;

  const mappedAssets: StudioAssetRow[] = (assets ?? []).map((a) => ({
    id: String(a.id),
    studio: String(a.studio),
    title: String(a.title),
    asset_type:
      a.asset_type === "image" ||
      a.asset_type === "video" ||
      a.asset_type === "audio" ||
      a.asset_type === "model_3d" ||
      a.asset_type === "sitemap"
        ? a.asset_type
        : "text",
    content_text: typeof a.content_text === "string" ? a.content_text : null,
    created_at: String(a.created_at),
  }));

  return { brandDna, creditsBalance, assets: mappedAssets };
}

export async function saveBrandDna(input: BrandDnaRow): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { error } = await db.from("brand_dna").upsert({
    user_id: userId,
    brand_name: input.brand_name,
    audience: input.audience,
    tone: input.tone,
    colors: input.colors,
    visual_style: input.visual_style,
    references_notes: input.references_notes,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function runCustomerStudioJob(input: {
  studio: string;
  title: string;
  prompt: string;
  qualityMode?: CustomerQualityMode;
  projectId?: string;
}): Promise<{
  jobId: string;
  assetId: string;
  outputText: string;
  model: string;
  creditsUsed: number;
  qualityScore: number;
  qualityPassed: boolean;
  qualityIssues: string[];
}> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const creditsCost = getStudioCreditCost(input.studio);

  const extras = await getCustomerWorkspaceExtras();
  if (extras.creditsBalance < creditsCost) {
    throw new Error(
      `Insufficient credits (${extras.creditsBalance} remaining, ${creditsCost} required). Upgrade your plan in Account.`,
    );
  }

  const dnaContext = extras.brandDna
    ? `Brand DNA:\n- Brand: ${extras.brandDna.brand_name}\n- Audience: ${extras.brandDna.audience}\n- Tone: ${extras.brandDna.tone}\n- Colors: ${extras.brandDna.colors}\n- Visual style: ${extras.brandDna.visual_style}`
    : "Brand DNA: Not configured yet.";

  const reusableAssets = extras.assets
    .slice(0, 3)
    .map((a) => `- [${a.studio} · ${a.asset_type}] ${a.title}: ${(a.content_text ?? "").slice(0, 260)}`)
    .join("\n");
  const reuseContext = reusableAssets ? `\n\nPrior Approved/Generated Assets to Reuse:\n${reusableAssets}` : "";

  const { data: job, error: jobErr } = await db
    .from("studio_jobs")
    .insert({
      user_id: userId,
      project_id: input.projectId || null,
      studio: input.studio,
      prompt: input.prompt,
      model: "openai/gpt-6.1-sol",
      provider: "lovable_gateway",
      estimated_credits: creditsCost,
      status: "running",
    })
    .select("id")
    .single();

  if (jobErr || !job) throw new Error(jobErr?.message ?? "Could not start studio job");
  const jobId = String(job.id);

  try {
    const res = await executeIntelligentTask({
      db,
      userId,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      taskCategory: input.studio === "Cinema Studio" ? "scriptwriting" : "creative_direction",
      routingMode: mapCustomerModeToRouting(input.qualityMode ?? "PRO"),
      instructions: `You are Trinity AI's ${input.studio} specialist. Produce concrete, production-ready creative deliverables (scripts, shot lists, prompts, sitemaps, copy, or audio/3D specs) tailored to the user's Brand DNA and reusing prior studio assets where relevant.\n${dnaContext}${reuseContext}`,
      prompt: input.prompt,
      cacheKey: `studio:${userId}:${input.studio}:${input.qualityMode ?? "PRO"}:${input.prompt.trim().toLowerCase()}`,
    });

    const quality = evaluateDeterministicAssetQuality({
      studio: input.studio,
      content: res.text,
    });

    await db
      .from("studio_jobs")
      .update({
        status: "succeeded",
        model: res.modelId,
        provider: res.provider,
        output_text: quality.passed
          ? res.text
          : `${res.text}\n\n[Quality Check Note (score ${quality.score}): ${quality.issues.join("; ")}]`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    const STUDIO_ASSET_TYPE_MAP: Record<string, StudioAssetRow["asset_type"]> = {
      "Cinema Studio": "video",
      "Image Studio": "image",
      "Website Studio": "sitemap",
      "Sound Lab": "audio",
      "3D Studio": "model_3d",
    };
    const assetType: StudioAssetRow["asset_type"] = STUDIO_ASSET_TYPE_MAP[input.studio] ?? "text";

    const { data: asset } = await db
      .from("studio_assets")
      .insert({
        user_id: userId,
        project_id: input.projectId || null,
        job_id: jobId,
        studio: input.studio,
        title: input.title,
        asset_type: assetType,
        content_text: res.text,
      })
      .select("id")
      .single();

    await db.from("credit_ledger").insert({
      user_id: userId,
      delta: -creditsCost,
      reason: `studio_generation:${input.studio}`,
      studio: input.studio,
    });

    return {
      jobId,
      assetId: asset ? String(asset.id) : jobId,
      outputText: res.text,
      model: res.modelId,
      creditsUsed: creditsCost,
      qualityScore: quality.score,
      qualityPassed: quality.passed,
      qualityIssues: quality.issues,
    };
  } catch (err) {
    await db
      .from("studio_jobs")
      .update({
        status: "failed",
        error: err instanceof Error ? err.message : "generation_failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    throw err;
  }
}

export async function createCustomerProductionBible(input: {
  title: string;
  aspectRatio: string;
  visualIdentity: VisualIdentitySpec;
  brief: string;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  return createProductionBible({
    db,
    userId,
    title: input.title,
    aspectRatio: input.aspectRatio,
    visualIdentity: input.visualIdentity,
    brief: input.brief,
  });
}

export async function regenerateCustomerBibleScene(input: {
  bibleId: string;
  sceneNumber: number;
  feedback: string;
}) {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  return regenerateSingleBibleScene({
    db,
    userId,
    bibleId: input.bibleId,
    sceneNumber: input.sceneNumber,
    feedback: input.feedback,
  });
}

export async function deleteCustomerAsset(assetId: string): Promise<{ ok: boolean }> {
  const userId = await requireCustomerUserId();
  const db = getConsoleAdminClient();
  const { error } = await db
    .from("studio_assets")
    .delete()
    .eq("id", assetId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function submitSupportInquiry(input: {
  name: string;
  email: string;
  topic: string;
  message: string;
}): Promise<{ ok: boolean }> {
  try {
    const db = getConsoleAdminClient();
    const { error } = await db.from("support_inquiries").insert({
      name: input.name,
      email: input.email.toLowerCase(),
      topic: input.topic,
      message: input.message,
    });
    if (error && !isMissingTableError(error)) {
      throw new Error(error.message);
    }
    await sendTelegramAlert(
      "prospect.replied",
      `New contact inquiry (${input.topic}) from ${input.name}: ${input.message.slice(0, 200)}`,
    );
    return { ok: true };
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : "Could not submit inquiry", { cause: err });
  }
}
