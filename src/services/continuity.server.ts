import type { SupabaseClient } from "@supabase/supabase-js";
import { executeIntelligentTask } from "./trinity-intelligence.server";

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
  return scenes.map((scene, idx) => {
    const prev = idx > 0 ? scenes[idx - 1] : undefined;
    const inheritedStart =
      scene.startFrameRef ?? (prev?.endFrameRef ? prev.endFrameRef : `scene_${idx}_end_frame`);
    return {
      ...scene,
      startFrameRef: idx === 0 ? scene.startFrameRef : inheritedStart,
      endFrameRef: scene.endFrameRef ?? `scene_${scene.sceneNumber}_end_frame`,
    };
  });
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
}): Promise<{ id: string; scenes: SceneSpec[] }> {
  const ai = await executeIntelligentTask({
    db: params.db,
    userId: params.userId,
    taskCategory: "scriptwriting",
    routingMode: "premium",
    instructions: `Create a 4-scene commercial storyboard for "${params.title}" (${params.aspectRatio}). Keep strict continuity with:\n- Character: ${params.visualIdentity.characterIdentity}\n- Product: ${params.visualIdentity.productIdentity}\n- Environment: ${params.visualIdentity.environment}\n- Lighting: ${params.visualIdentity.lighting}\n- Color Grading: ${params.visualIdentity.colorGrading}\n- Camera: ${params.visualIdentity.cameraLanguage}\nFormat each scene clearly as Scene 1..4.`,
    prompt: params.brief,
  });

  const baseScenes: SceneSpec[] = [1, 2, 3, 4].map((n) => ({
    sceneNumber: n,
    title: `Scene ${n}`,
    prompt: `${params.visualIdentity.cameraLanguage}, ${params.visualIdentity.lighting}, ${params.visualIdentity.colorGrading} — Part ${n} of ${params.title}: ${ai.text.slice((n - 1) * 180, n * 180) || params.brief.slice(0, 120)}`,
    durationSec: 5,
    status: "planned",
  }));

  const chained = chainSceneContinuityFrames(baseScenes);

  const { data, error } = await params.db
    .from("video_production_bibles")
    .insert({
      user_id: params.userId,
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

  const rawScenes: unknown[] = Array.isArray(bible.scenes) ? bible.scenes : [];
  const scenes: SceneSpec[] = rawScenes
    .filter((s: unknown): s is Record<string, unknown> => typeof s === "object" && s !== null)
    .map((s: Record<string, unknown>, idx: number) => ({
      sceneNumber: typeof s["sceneNumber"] === "number" ? s["sceneNumber"] : idx + 1,
      title: typeof s["title"] === "string" ? s["title"] : `Scene ${idx + 1}`,
      prompt: typeof s["prompt"] === "string" ? s["prompt"] : "",
      durationSec: typeof s["durationSec"] === "number" ? s["durationSec"] : 5,
      startFrameRef: typeof s["startFrameRef"] === "string" ? s["startFrameRef"] : undefined,
      endFrameRef: typeof s["endFrameRef"] === "string" ? s["endFrameRef"] : undefined,
      status: "planned",
    }));

  const target = scenes.find((s) => s.sceneNumber === params.sceneNumber);
  if (!target) throw new Error("Scene not found");

  const ai = await executeIntelligentTask({
    db: params.db,
    userId: params.userId,
    taskCategory: "scriptwriting",
    routingMode: "premium",
    instructions: "Refine this single commercial scene prompt while preserving continuity.",
    prompt: `Original scene: ${target.prompt}\nOwner/Customer feedback: ${params.feedback}`,
  });

  target.prompt = ai.text.slice(0, 800);
  target.rejectionReason = params.feedback;
  const chained = chainSceneContinuityFrames(scenes);

  await params.db
    .from("video_production_bibles")
    .update({
      scenes: chained,
      regenerations_used: used + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.bibleId);

  return {
    scenes: chained,
    regenerationsUsed: used + 1,
    regenerationBudget: budget,
  };
}
