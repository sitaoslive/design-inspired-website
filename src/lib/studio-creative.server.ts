import type { SupabaseClient } from "@supabase/supabase-js";
import {
  socialProductionInstructions,
  validateSocialPackage,
  SOCIAL_SPEC_VERSION,
  requestedSocialFormats,
} from "@/domain/social-production";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { evaluateDeterministicAssetQuality } from "@/services/continuity.server";
import { mapCustomerModeToRouting, type CustomerQualityMode } from "@/domain/ai-router";

export async function generateStudioCreative(
  input: { studio: string; title: string; prompt: string; projectId?: string },
  context: {
    db: SupabaseClient;
    userId: string;
    brandId: string | null;
    qualityMode: CustomerQualityMode;
    dnaContext: string;
    discoveryContext: string;
    projectContext: string;
    reuseContext: string;
    visualContext: string;
    knowledgeContext: string;
  },
) {
  const {
    db,
    userId,
    brandId,
    qualityMode,
    dnaContext,
    discoveryContext,
    projectContext,
    reuseContext,
    visualContext,
    knowledgeContext,
  } = context;
  const social = input.studio === "Social Studio";
  const socialBrief = `${input.title}\n${input.prompt}`;
  const instructions = `You are Trinity AI's ${input.studio} specialist. Produce concrete, production-ready creative deliverables (scripts, shot lists, prompts, sitemaps, copy, or audio/3D specs) tailored to the user's Brand DNA and reusing prior studio assets where relevant.\n${social ? socialProductionInstructions(socialBrief) + "\n" : ""}${dnaContext}${discoveryContext}${projectContext}${reuseContext}${visualContext}${knowledgeContext}`;
  const generationParams = {
    db,
    userId,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    taskCategory:
      input.studio === "Cinema Studio"
        ? ("scriptwriting" as const)
        : ("creative_direction" as const),
    routingMode: mapCustomerModeToRouting(qualityMode),
    instructions,
    ...(social
      ? {
          neokensOnly: true,
          maxInputTokens: 18000,
          maxOutputTokens: Math.min(
            16000,
            4200 * Math.max(1, requestedSocialFormats(socialBrief).length),
          ),
          validateCache: (text: string) => validateSocialPackage(text, socialBrief).passed,
        }
      : {}),
    prompt: social ? socialBrief : input.prompt,
    cacheKey: JSON.stringify([
      social ? SOCIAL_SPEC_VERSION : "studio-v3",
      ...(social ? [input.title] : []),
      userId,
      brandId,
      input.projectId ?? null,
      input.studio,
      qualityMode,
      dnaContext,
      discoveryContext,
      projectContext,
      reuseContext,
      visualContext,
      knowledgeContext,
      input.prompt,
    ]),
  };
  let res = await executeIntelligentTask(generationParams);
  let socialQuality = social ? validateSocialPackage(res.text, socialBrief) : null;
  if (socialQuality && !socialQuality.passed) {
    // One bounded correction. Never turn missing evidence into an invented claim.
    res = await executeIntelligentTask({
      ...generationParams,
      skipCache: true,
      cacheKey: undefined,
      prompt: `${socialBrief}\nCorrect these validation failures without inventing evidence or changing the requested format: ${JSON.stringify(socialQuality.issues).slice(0, 2500)}. Produce a complete fresh JSON package. Do not repeat invalid claims.`,
    });
    socialQuality = validateSocialPackage(res.text, socialBrief);
  }
  if (socialQuality && !socialQuality.passed) {
    throw new Error(
      "Social production validation failed: " + socialQuality.issues.slice(0, 5).join("; "),
    );
  }
  if (socialQuality?.data) res = { ...res, text: JSON.stringify(socialQuality.data, null, 2) };
  const quality =
    socialQuality ??
    evaluateDeterministicAssetQuality({
      studio: input.studio,
      content: res.text,
    });

  return { res, quality };
}
