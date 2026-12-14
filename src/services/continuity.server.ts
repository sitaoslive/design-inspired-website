import type { SupabaseClient } from "@supabase/supabase-js";
import { buildCinemaDraft, cinemaSceneSchema } from "@/domain/cinema-plan";

export interface SceneSpec {
  sceneNumber: number;
  title: string;
  prompt: string;
  durationSec: number;
  startFrameRef?: string | undefined;
  endFrameRef?: string | undefined;
  status: "planned" | "generating" | "ready" | "approved" | "rejected";
  rejectionReason?: string | undefined;
}

export interface VisualIdentitySpec {
  characterIdentity: string;
  productIdentity: string;
  environment: string;
  lighting: string;
  colorGrading: string;
  cameraLanguage: string;
}

export function chainSceneContinuityFrames(scenes: readonly SceneSpec[]): SceneSpec[] {
  return scenes.map((scene, idx) => ({
    ...scene,
    startFrameRef: scene.startFrameRef ?? (idx > 0 ? scenes[idx - 1]?.endFrameRef : undefined),
  }));
}

export function evaluateDeterministicAssetQuality(input: {
  studio: string;
  content: string;
  minLength?: number;
}): { passed: boolean; score: number; issues: string[] } {
  const issues: string[] = [];
  const trimmed = input.content.trim();
  const minLen = input.minLength ?? 40;

  if (trimmed.length < minLen) {
    issues.push(`Output too short (${trimmed.length} < ${minLen} chars)`);
  }
  if (/todo|placeholder|lorem ipsum/i.test(trimmed)) {
    issues.push("Contains placeholder text");
  }
  if (input.studio === "Cinema Studio" && !/scene|shot|camera|lighting/i.test(trimmed)) {
    issues.push("Cinema output missing scene/camera/lighting direction");
  }

  const score = Math.max(0, Number((1 - issues.length * 0.3).toFixed(2)));
  return { passed: issues.length === 0, score, issues };
}

export async function createProductionBible(params: {
  db: SupabaseClient;
  userId: string;
  title: string;
  aspectRatio: string;
  visualIdentity: VisualIdentitySpec;
  brief: string;
  brandId?: string | undefined;
  referenceIds?: string[] | undefined;
  knowledgeRevision?: number | null | undefined;
}): Promise<{ id: string; scenes: SceneSpec[] }> {
  const chained: SceneSpec[] = buildCinemaDraft(
    params.brief,
    Object.entries(params.visualIdentity)
      .map(([key, value]) => key + ": " + value)
      .join("\n"),
  );

  const { data, error } = await params.db
    .from("video_production_bibles")
    .insert({
      user_id: params.userId,
      brand_id: params.brandId ?? null,
      reference_ids: params.referenceIds ?? [],
      dna_knowledge_revision: params.knowledgeRevision ?? null,
      title: params.title,
      aspect_ratio: params.aspectRatio,
      visual_identity: params.visualIdentity,
      scenes: chained,
      regeneration_budget: 3,
      regenerations_used: 0,
    })
    .select("id")
    .single();

  if (error || !data) throw new Error(error?.message ?? "Could not create production bible");
  return { id: String(data.id), scenes: chained };
}

export async function regenerateSingleBibleScene(params: {
  db: SupabaseClient;
  userId: string;
  bibleId: string;
  sceneNumber: number;
  feedback: string;
}): Promise<{ scenes: SceneSpec[]; regenerationsUsed: number; regenerationBudget: number }> {
  const { data: bible, error } = await params.db
    .from("video_production_bibles")
    .select("*")
    .eq("id", params.bibleId)
    .eq("user_id", params.userId)
    .single();

  if (error || !bible) throw new Error("Production bible not found");

  const used = Number(bible.regenerations_used ?? 0);
  const budget = Number(bible.regeneration_budget ?? 3);
  if (used >= budget) {
    throw new Error(`Regeneration budget exhausted (${used}/${budget}).`);
  }

  const scenes = cinemaSceneSchema.array().parse(bible.scenes);
  const target = scenes.find((s) => s.sceneNumber === params.sceneNumber);
  if (!target) throw new Error("Scene not found");
  target.prompt = (target.prompt + "\nRevision direction: " + params.feedback).slice(0, 8000);
  target.status = "planned";
  delete target.rejectionReason;
  const { data: saved, error: saveError } = await params.db
    .from("video_production_bibles")
    .update({
      scenes,
      regenerations_used: used + 1,
      revision: Number(bible.revision) + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.bibleId)
    .eq("user_id", params.userId)
    .eq("revision", bible.revision)
    .select("id")
    .maybeSingle();
  if (saveError || !saved) throw new Error("Scene changed. Reload the saved production plan.");
  return { scenes, regenerationsUsed: used + 1, regenerationBudget: budget };
}
