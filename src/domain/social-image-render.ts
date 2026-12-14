import { makeRenderManifest } from "./social-render";
import type { SocialPackage } from "./social-production";

export const SOCIAL_IMAGE_MODEL = "fal-ai/flux-2-pro";
export function socialImageUnits(asset: SocialPackage["assets"][number]) {
  const manifest = makeRenderManifest(asset);
  const units = new Map<string, { key: string; prompt: string; width: number; height: number }>();
  const width = 1152;
  const height = asset.format === "instagram_carousel" ? 1440 : 2048;
  const add = (key: string, prompt: string) => {
    if (!units.has(key)) units.set(key, { key, prompt, width, height });
  };
  for (const unit of manifest.units) {
    if (unit.type === "image") add(unit.id, unit.prompt);
    else {
      add(unit.startFrameKey, unit.startFramePrompt);
      add(unit.endFrameKey, unit.endFramePrompt);
    }
  }
  return [...units.values()];
}
export async function socialImageJobId(input: {
  userId: string;
  assetId: string;
  revision: number;
  assetIndex: number;
  key: string;
  prompt: string;
}) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify([
          SOCIAL_IMAGE_MODEL,
          {
            userId: input.userId,
            assetId: input.assetId,
            revision: input.revision,
            assetIndex: input.assetIndex,
            key: input.key,
            prompt: input.prompt,
          },
        ]),
      ),
    ),
  );
  bytes[6] = ((bytes[6] ?? 0) & 15) | 80;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return (
    hex.slice(0, 8) +
    "-" +
    hex.slice(8, 12) +
    "-" +
    hex.slice(12, 16) +
    "-" +
    hex.slice(16, 20) +
    "-" +
    hex.slice(20)
  );
}
