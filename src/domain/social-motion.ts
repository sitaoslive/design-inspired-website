import { makeRenderManifest } from "./social-render";
import type { SocialPackage } from "./social-production";
import { socialImageJobId } from "./social-image-render";

export const SOCIAL_VIDEO_MODEL = "fal-ai/ltx-2.3/image-to-video";
export function socialMotionUnits(asset: SocialPackage["assets"][number]) {
  const manifest = makeRenderManifest(asset);
  return manifest.units.flatMap((unit) => {
    if (unit.type !== "video") return [];
    const seconds = unit.durationMs / 1000;
    const renderSeconds = [6, 8, 10].find((n) => n >= seconds) ?? null;
    return [{ ...unit, renderSeconds, editSeconds: seconds }];
  });
}

export function socialVideoJobId(input: {
  userId: string;
  assetId: string;
  revision: number;
  assetIndex: number;
  key: string;
  prompt: string;
}) {
  return socialImageJobId({
    ...input,
    key: "motion:" + input.key,
    prompt: SOCIAL_VIDEO_MODEL + "\n" + input.prompt,
  });
}
