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
import { sanitizeUntrustedScrapedText } from "@/services/research.server";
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

export function isSafePublicWebsiteUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http/https website URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === "::1"
  ) {
    throw new Error("Private or local network URLs are not permitted.");
  }
  return parsed;
}

export async function extractBrandDnaFromWebsite(websiteUrl: string): Promise<
  BrandDnaRow & { industry: string; sourceStatus: "fetched" | "domain_only" }
> {
  const userId = await requireCustomerUserId();
  const safeUrl = isSafePublicWebsiteUrl(websiteUrl);
  const db = getConsoleAdminClient();

  let pageSnippet = "";
  let sourceStatus: "fetched" | "domain_only" = "domain_only";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(safeUrl.toString(), {
        method: "GET",
        signal: controller.signal,
        headers: { "user-agent": "TrinityAI-BrandExtractor/1.0" },
      });
      if (res.ok) {
        const html = (await res.text()).slice(0, 48_000);
        const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
        const descMatch = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html);
        const stripped = html
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 1800);
        pageSnippet = sanitizeUntrustedScrapedText(
          `Title: ${titleMatch?.[1] ?? ""}\nMeta: ${descMatch?.[1] ?? ""}\nText: ${stripped}`,
        );
        sourceStatus = "fetched";
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    sourceStatus = "domain_only";
  }

  const ai = await executeIntelligentTask({
    db,
    userId,
    taskCategory: "data_extraction",
    routingMode: "economy",
    instructions:
      "Extract a concise Brand DNA JSON object with keys: brand_name, industry, audience, tone, colors, visual_style. Return ONLY valid JSON. Do not invent facts if absent; infer cleanly from the domain/title.",
    prompt: `Website: ${safeUrl.toString()}\nContent:\n${pageSnippet || `Domain only: ${safeUrl.hostname}`}`,
  });

  let parsed: Record<string, unknown> = {};
  try {
    const jsonMatch = /\{[\s\S]*\}/.exec(ai.text);
    if (jsonMatch) {
      const raw: unknown = JSON.parse(jsonMatch[0]);
      if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
        parsed = Object.fromEntries(Object.entries(raw));
      }
    }
  } catch {
    parsed = {};
  }

  return {
    brand_name:
      typeof parsed["brand_name"] === "string" && parsed["brand_name"].trim()
        ? parsed["brand_name"].trim()
        : safeUrl.hostname.replace(/^www\./, ""),
    industry:
      typeof parsed["industry"] === "string" && parsed["industry"].trim()
        ? parsed["industry"].trim()
        : "E-commerce & Brand",
    audience:
      typeof parsed["audience"] === "string" && parsed["audience"].trim()
        ? parsed["audience"].trim()
        : "Modern digital buyers",
    tone:
      typeof parsed["tone"] === "string" && parsed["tone"].trim()
        ? parsed["tone"].trim()
        : "Confident, refined, conversion-focused",
    colors:
      typeof parsed["colors"] === "string" && parsed["colors"].trim()
        ? parsed["colors"].trim()
        : "Near-black obsidian, crisp white, warm accent",
    visual_style:
      typeof parsed["visual_style"] === "string" && parsed["visual_style"].trim()
        ? parsed["visual_style"].trim()
        : "Editorial, high-contrast, cinematic",
    references_notes: `Extracted from ${safeUrl.toString()} (${sourceStatus})`,
    sourceStatus,
  };
}
