import { z } from "zod";

export const PICTURE_COMPOSE_MODEL = "fal-ai/ffmpeg-api/compose";
export const PICTURE_METADATA_MODEL = "fal-ai/ffmpeg-api/metadata";
export const PICTURE_MIDDLE_MODEL = "fal-ai/ffmpeg-api/extract-frame";

export function trustedFalMediaUrl(raw: string) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith(".fal.media")
  )
    throw new Error("Untrusted rendered media origin");
  return url.href;
}

export function pictureComposition(
  clips: { startMs: number; durationMs: number; url: string }[],
  durationMs: number,
) {
  if (
    clips.length < 2 ||
    clips.length > 10 ||
    !Number.isSafeInteger(durationMs) ||
    durationMs < 6000 ||
    durationMs > 60000
  )
    throw new Error("Unsupported picture timeline");
  let cursor = 0;
  const keyframes = clips.map((clip) => {
    if (clip.startMs !== cursor || !Number.isSafeInteger(clip.durationMs) || clip.durationMs <= 0)
      throw new Error("Picture timeline must be contiguous");
    cursor += clip.durationMs;
    return {
      timestamp: clip.startMs,
      duration: clip.durationMs,
      url: trustedFalMediaUrl(clip.url),
    };
  });
  if (cursor !== durationMs) throw new Error("Picture duration differs from storyboard");
  return { tracks: [{ id: "picture", type: "video" as const, keyframes }] };
}

const metadataSchema = z.object({
  media: z.object({
    media_type: z.literal("video"),
    content_type: z.string(),
    duration: z.number().finite().positive(),
    resolution: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
    fps: z.number().finite().positive(),
    start_frame_url: z.string().url(),
    end_frame_url: z.string().url(),
  }),
});
export function verifyPictureMetadata(raw: unknown, expectedMs: number) {
  const { media } = metadataSchema.parse(raw);
  const { width, height } = media.resolution;
  if (
    media.content_type !== "video/mp4" ||
    width < 1080 ||
    height < 1920 ||
    Math.abs(width / height - 9 / 16) > 0.015 ||
    Math.abs(media.duration * 1000 - expectedMs) > 200 ||
    media.fps < 23
  )
    throw new Error("Picture master failed resolution, format, frame-rate or timing verification");
  return {
    width,
    height,
    duration: media.duration,
    fps: media.fps,
    first: trustedFalMediaUrl(media.start_frame_url),
    last: trustedFalMediaUrl(media.end_frame_url),
  };
}
