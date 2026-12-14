import { hookRubricScore, WEEKLY_SOCIAL_TEST } from "@/domain/agency-playbook";
import { makeRenderManifest, inspectRaster, compareContent } from "@/domain/social-render";
import { socialImageUnits, socialImageJobId } from "@/domain/social-image-render";
import { socialPackageSchema } from "@/domain/social-production";
import { describe, expect, it } from "vitest";
import {
  requestedSocialFormats,
  socialProductionInstructions,
  validateSocialPackage,
} from "@/domain/social-production";
import { buildNexusTaskPlan } from "@/domain/capability-registry";

const hook = {
  spoken: "Look at the difference",
  onScreen: "Look at the difference",
  firstVisual: "Plain product beside a cinematic packshot",
  mechanism: "contrast",
  payoff: "See the change in product presentation",
};
const common = {
  concept: "From ordinary to iconic",
  audience: "Emerging coffee brands",
  buyerDesire: "A recognizable premium product",
  funnel: "conversion",
  offer: "WOW Reel",
  offerStatus: "confirmed",
  commercialGoal: "Generate qualified preview requests",
  evidence: [],
  hooks: [
    hook,
    { ...hook, onScreen: "Your packaging deserves better", mechanism: "demonstration" },
    { ...hook, onScreen: "One product, two perceptions", mechanism: "curiosity" },
  ],
  selectedHook: 0,
  visualSystem: {
    palette: "Black and orange",
    typography: "Archivo bold",
    lighting: "Warm key light",
    subjectIdentity: "Same coffee pouch",
    composition: "Centered hero",
    safeArea: "Keep type in center",
    exclusions: "No fake labels",
  },
  caption: "See how the same product can be presented differently.",
  title: "From ordinary to iconic",
  cover: "Before and after split",
  cta: {
    copy: "Request your preview",
    destination: "Confirmed booking page",
    destinationStatus: "confirmed",
    successMetric: "Qualified requests",
  },
  experiment: {
    hypothesis: "Visual contrast improves qualified visits",
    variable: "Opening hook",
    primaryMetric: "Qualified requests",
    guardrailMetric: "Cost per request",
  },
  accessibility: "Readable captions and alt text",
  rightsAndDisclosure: "Original concept demonstration",
};
const baseScene = {
  number: 1,
  startMs: 0,
  endMs: 2000,
  role: "hook",
  startFrame: "Plain coffee pouch",
  endFrame: "Pouch on dark stone",
  camera: "Slow push in",
  action: "Rotate coffee pouch",
  lighting: "Warm studio lighting",
  renderPrompt: "Coffee pouch on stone with warm rim light",
  negativePrompt: "No distorted logos",
  overlay: hook.onScreen,
  voiceover: "Look at the difference",
  sound: "Quiet percussion",
  transition: "cut",
};
const video = () => ({
  ...common,
  format: "instagram_reel",
  durationMs: 10000,
  audioContinuity: "Consistent music bed across scenes",
  scenes: [
    baseScene,
    {
      ...baseScene,
      number: 2,
      startMs: 2000,
      endMs: 7000,
      role: "proof",
      startFrame: baseScene.endFrame,
      endFrame: "Final pouch hero",
      overlay: "Same pouch",
      transition: "match",
    },
    { ...baseScene, number: 3, startMs: 7000, endMs: 10000, role: "cta", overlay: common.cta.copy },
  ],
});
const carousel = () => ({
  ...common,
  format: "instagram_carousel",
  slides: ["hook", "insight", "payoff", "cta"].map((role, i) => ({
    number: i + 1,
    role,
    headline: [hook.onScreen, "Change the light", "Create a premium impression", common.cta.copy][
      i
    ],
    supportingCopy: "One product, different presentation.",
    visualPrompt: "Coffee pouch in premium editorial setting",
    layout: "Centered composition",
    swipeTransition: "Carry orange line into next slide",
    altText: "Coffee pouch on a studio background",
  })),
});
const check = (asset: unknown, brief = "Instagram Reel") =>
  validateSocialPackage(JSON.stringify({ assets: [asset] }), brief);

describe("Social production contract", () => {
  it("validates a complete native reel and carousel", () => {
    expect(check(video()).passed).toBe(true);
    expect(check(carousel(), "Instagram carousel").passed).toBe(true);
  });
  it("rejects generic prose and incomplete outputs", () => {
    expect(validateSocialPackage("Create a viral video", "TikTok").passed).toBe(false);
    expect(check({ format: "instagram_reel" }).passed).toBe(false);
  });
  it("rejects mismatched format, duplicated hooks, unverified claims and proposed conversion CTA", () => {
    expect(check(video(), "YouTube Short").passed).toBe(false);
    expect(check({ ...video(), hooks: [hook, hook, hook] }).passed).toBe(false);
    expect(
      check({
        ...video(),
        evidence: [
          { claim: "Doubles sales", status: "requires_verification", source: "Not yet measured" },
        ],
      }).passed,
    ).toBe(false);
    expect(
      check({ ...video(), cta: { ...common.cta, destinationStatus: "proposed" } }).passed,
    ).toBe(false);
  });
  it("rejects broken continuity, late hook, wrong overlay, and incomplete carousel payoff", () => {
    const v = video();
    expect(
      check({
        ...v,
        scenes: v.scenes.map((s, i) => (i === 1 ? { ...s, startFrame: "Different scene" } : s)),
      }).passed,
    ).toBe(false);
    expect(
      check({ ...v, scenes: v.scenes.map((s, i) => (i === 0 ? { ...s, endMs: 4000 } : s)) }).passed,
    ).toBe(false);
    expect(
      check({
        ...v,
        scenes: v.scenes.map((s, i) => (i === 0 ? { ...s, overlay: "Different opening" } : s)),
      }).passed,
    ).toBe(false);
    const c = carousel();
    expect(
      check(
        {
          ...c,
          slides: c.slides.map((s) => (s.role === "payoff" ? { ...s, role: "tension" } : s)),
        },
        "carousel",
      ).passed,
    ).toBe(false);
  });
  it("supports independent native formats and avoids submitting unvalidated reel prompts to LTX", () => {
    expect(
      requestedSocialFormats(
        "Reel, carrousel, TikTok, YouTube Shorts, Instagram Stories, paid vertical ads",
      ),
    ).toHaveLength(6);
    expect(socialProductionInstructions("TikTok")).toContain("tiktok");
    const plan = buildNexusTaskPlan("Produce an Instagram Reel for my website");
    expect(plan.steps.some((s) => s.assignedAgent === "social_director")).toBe(true);
    expect(plan.steps.some((s) => s.capabilityId === "ltx_video")).toBe(false);
  });
});

describe("Agency production pipeline", () => {
  it("uses a stable shared keyframe and rejects low resolution", () => {
    const asset = socialPackageSchema.parse({ assets: [video()] }).assets[0]!;
    const manifest = makeRenderManifest(asset);
    expect(manifest.publishAuthorized).toBe(false);
    expect(socialImageUnits(asset).map((u) => u.key)).toEqual([
      "scene-1-start",
      "scene-1-end",
      "scene-2-end",
      "scene-3-start",
      "scene-3-end",
    ]);
    expect(
      inspectRaster({ width: 1080, height: 1350, expectedWidth: 1080, expectedHeight: 1350 })
        .passed,
    ).toBe(true);
    expect(
      inspectRaster({ width: 200, height: 200, expectedWidth: 1080, expectedHeight: 1350 }).passed,
    ).toBe(false);
  });
  it("makes image submission idempotent and revision-specific", async () => {
    const input = {
      userId: "owner",
      assetId: "asset",
      revision: 1,
      assetIndex: 0,
      key: "slide-1",
      prompt: "One visual",
    };
    expect(await socialImageJobId(input)).toBe(await socialImageJobId(input));
    expect(await socialImageJobId(input)).toBe(
      await socialImageJobId({
        prompt: input.prompt,
        key: input.key,
        assetIndex: input.assetIndex,
        revision: input.revision,
        assetId: input.assetId,
        userId: input.userId,
      }),
    );
    expect(await socialImageJobId(input)).not.toBe(
      await socialImageJobId({ ...input, revision: 2 }),
    );
  });
  it("scores an editorial rubric without inference and limits comparisons to comparable observations", () => {
    expect(
      hookRubricScore({
        relevance: 5,
        specificity: 5,
        clarity: 5,
        visualPayoff: 5,
        originality: 5,
        commercialIntent: 5,
      }),
    ).toBe(100);
    expect(WEEKLY_SOCIAL_TEST.filter((p) => p.format === "instagram_carousel")).toHaveLength(2);
    const first = {
      id: "a",
      format: "reel",
      objective: "leads",
      windowHours: 72,
      reach: 1000,
      sends: 20,
      saves: 10,
      qualifiedLeads: 5,
      netRevenueCents: null,
      spendCents: null,
    };
    expect(compareContent(first, { ...first, id: "b", reach: 100 }).comparable).toBe(false);
    const comparison = compareContent(first, { ...first, id: "b", sends: 40 });
    expect(comparison.comparable).toBe(true);
    if (comparison.comparable) expect(comparison.b.sendsPer1000).toBe(40);
  });
});
