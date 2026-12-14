import { z } from "zod";
import { trustedFalMediaUrl } from "./social-video-master";

export const AUDIO_TTS_MODEL = "fal-ai/elevenlabs/tts/turbo-v2.5";
export const AUDIO_MUSIC_MODEL = "fal-ai/stable-audio-25/text-to-audio";
export const AUDIO_NORMALIZE_MODEL = "fal-ai/ffmpeg-api/loudnorm";

export function audioResultUrl(raw: unknown) {
  const parsed = z
    .object({ audio: z.union([z.string().url(), z.object({ url: z.string().url() })]) })
    .parse(raw);
  return trustedFalMediaUrl(typeof parsed.audio === "string" ? parsed.audio : parsed.audio.url);
}

export function verifyAudioDuration(raw: unknown, minimumMs: number, maximumMs: number) {
  const { media } = z
    .object({
      media: z.object({
        media_type: z.literal("audio"),
        duration: z.number().finite().positive(),
        content_type: z.string().startsWith("audio/"),
      }),
    })
    .parse(raw);
  const durationMs = Math.round(media.duration * 1000);
  if (durationMs < minimumMs || durationMs > maximumMs)
    throw new Error("Audio does not fit its approved timeline");
  return durationMs;
}

export function soundComposition(input: {
  picture: string;
  durationMs: number;
  music: string;
  voices: { timestamp: number; duration: number; url: string }[];
}) {
  const { durationMs } = input;
  if (
    !Number.isSafeInteger(durationMs) ||
    durationMs < 6000 ||
    durationMs > 60000 ||
    input.voices.length > 10
  )
    throw new Error("Invalid soundtrack duration");
  let cursor = 0;
  const voices = input.voices.map((v) => {
    if (
      !Number.isSafeInteger(v.timestamp) ||
      !Number.isSafeInteger(v.duration) ||
      v.timestamp < cursor ||
      v.duration <= 0 ||
      v.timestamp + v.duration > durationMs
    )
      throw new Error("Overlapping or truncated narration");
    cursor = v.timestamp + v.duration;
    return { ...v, url: trustedFalMediaUrl(v.url) };
  });
  return {
    tracks: [
      {
        id: "picture",
        type: "video",
        keyframes: [{ timestamp: 0, duration: durationMs, url: trustedFalMediaUrl(input.picture) }],
      },
      {
        id: "music",
        type: "audio",
        keyframes: [{ timestamp: 0, duration: durationMs, url: trustedFalMediaUrl(input.music) }],
      },
      ...(voices.length ? [{ id: "narration", type: "audio", keyframes: voices }] : []),
    ],
  };
}
