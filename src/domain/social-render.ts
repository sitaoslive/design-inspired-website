import { SOCIAL_FORMATS, type SocialPackage } from "./social-production";
import { AGENCY_PLAYBOOK_VERSION } from "./agency-playbook";

type Asset = SocialPackage["assets"][number];
export function makeRenderManifest(asset: Asset) {
  const spec = SOCIAL_FORMATS[asset.format];
  const identity = Object.entries(asset.visualSystem)
    .map(([k, v]) => k + ": " + v)
    .join("; ");
  const base = {
    playbook: AGENCY_PLAYBOOK_VERSION,
    format: asset.format,
    width: spec.width,
    height: spec.height,
    title: asset.title,
    visualSystem: asset.visualSystem,
    status: "planned" as const,
    publishAuthorized: false,
    caption: asset.caption,
    cta: asset.cta,
    rightsAndDisclosure: asset.rightsAndDisclosure,
  };
  if (asset.format === "instagram_carousel")
    return {
      ...base,
      units: asset.slides.map((s) => ({
        id: "slide-" + s.number,
        type: "image" as const,
        prompt:
          identity +
          "\n" +
          s.visualPrompt +
          "\nLayout: " +
          s.layout +
          "\nReserve space for separate typesetting. No invented letters, logos or watermarks.",
        overlay: s.headline,
        supportingCopy: s.supportingCopy,
        altText: s.altText,
        transition: s.swipeTransition,
      })),
    };
  return {
    ...base,
    durationMs: asset.durationMs,
    audioContinuity: asset.audioContinuity,
    units: asset.scenes.map((s, i) => ({
      id: "scene-" + s.number,
      type: "video" as const,
      durationMs: s.endMs - s.startMs,
      startMs: s.startMs,
      startFrameKey:
        i > 0 && s.transition.toLowerCase() === "match"
          ? "scene-" + (s.number - 1) + "-end"
          : "scene-" + s.number + "-start",
      endFrameKey: "scene-" + s.number + "-end",
      startFramePrompt: identity + "\n" + s.startFrame,
      endFramePrompt: identity + "\n" + s.endFrame,
      prompt:
        identity +
        "\n" +
        s.renderPrompt +
        "\nCamera: " +
        s.camera +
        "\nAction: " +
        s.action +
        "\nLighting: " +
        s.lighting +
        "\nExclude: " +
        s.negativePrompt,
      overlay: s.overlay,
      voiceover: s.voiceover,
      sound: s.sound,
      transition: s.transition,
    })),
  };
}

export function inspectRaster(input: {
  width: number;
  height: number;
  expectedWidth: number;
  expectedHeight: number;
}) {
  const issues: string[] = [];
  if (
    ![input.width, input.height, input.expectedWidth, input.expectedHeight].every(
      (v) => Number.isSafeInteger(v) && v > 0,
    )
  )
    return { passed: false, issues: ["Invalid image dimensions"] };
  if (input.width < input.expectedWidth || input.height < input.expectedHeight)
    issues.push("Image resolution is below the target; replace with a higher-resolution source");
  if (Math.abs(input.width / input.height - input.expectedWidth / input.expectedHeight) > 0.025)
    issues.push("Aspect ratio differs from the target; review crop");
  return { passed: issues.length === 0, issues };
}

export type ContentObservation = {
  id: string;
  format: string;
  objective: string;
  windowHours: number;
  reach: number;
  sends: number;
  saves: number;
  qualifiedLeads: number;
  netRevenueCents: number | null;
  spendCents: number | null;
};
export function compareContent(a: ContentObservation, b: ContentObservation) {
  const valid = (x: ContentObservation) =>
    [x.reach, x.sends, x.saves, x.qualifiedLeads, x.windowHours].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ) &&
    x.windowHours > 0 &&
    (x.netRevenueCents === null || Number.isSafeInteger(x.netRevenueCents)) &&
    (x.spendCents === null || (Number.isSafeInteger(x.spendCents) && x.spendCents >= 0));
  if (
    !valid(a) ||
    !valid(b) ||
    a.id === b.id ||
    a.format !== b.format ||
    a.objective !== b.objective ||
    a.windowHours !== b.windowHours ||
    Math.min(a.reach, b.reach) < 500
  )
    return {
      comparable: false as const,
      reason:
        "Require distinct assets, same format/objective/measurement window and at least 500 reached per asset (initial heuristic, not statistical significance).",
    };
  const rates = (x: ContentObservation) => ({
    sendsPer1000: (x.sends / x.reach) * 1000,
    savesPer1000: (x.saves / x.reach) * 1000,
    leadsPer1000: (x.qualifiedLeads / x.reach) * 1000,
    netRevenuePer1000Cents:
      x.netRevenueCents === null ? null : (x.netRevenueCents / x.reach) * 1000,
    costPerLeadCents:
      x.spendCents === null || x.qualifiedLeads === 0 ? null : x.spendCents / x.qualifiedLeads,
  });
  return {
    comparable: true as const,
    a: rates(a),
    b: rates(b),
    causality: "not_established" as const,
    recommendation:
      "Use as a directional signal for a controlled next test; do not automatically scale spend.",
  };
}
