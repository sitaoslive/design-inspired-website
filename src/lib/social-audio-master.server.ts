import { z } from "zod";
import type { SocialPackage } from "@/domain/social-production";
import {
  AUDIO_TTS_MODEL,
  AUDIO_MUSIC_MODEL,
  AUDIO_NORMALIZE_MODEL,
  audioResultUrl,
  verifyAudioDuration,
  soundComposition,
} from "@/domain/social-audio";
import {
  PICTURE_COMPOSE_MODEL,
  PICTURE_METADATA_MODEL,
  trustedFalMediaUrl,
  verifyPictureMetadata,
} from "@/domain/social-video-master";
import {
  runPictureUtility,
  type PictureContext,
  pictureMasterCosts,
} from "./social-video-master.server";

type Asset = Exclude<SocialPackage["assets"][number], { format: "instagram_carousel" }>;

export function audioMasterCosts() {
  if (
    process.env["TRINITY_SOCIAL_AUDIO_ENABLED"] !== "true" ||
    process.env["TRINITY_AUDIO_COMMERCIAL_RIGHTS_CONFIRMED"] !== "true"
  )
    throw new Error("Configure approved voice and music rights before soundtrack production");
  const voice = process.env["TRINITY_SOCIAL_VOICE"];
  const values = [
    "TRINITY_SOCIAL_TTS_MAX_CENTS",
    "TRINITY_SOCIAL_MUSIC_MAX_CENTS",
    "TRINITY_SOCIAL_NORMALIZE_MAX_CENTS",
  ].map((key) => Number(process.env[key]));
  if (
    !voice ||
    voice.length > 120 ||
    values.some((n) => !Number.isSafeInteger(n) || n < 1 || n > 10000)
  )
    throw new Error("Configure voice and verified soundtrack cost ceilings");
  return { voice, tts: values[0]!, music: values[1]!, normalize: values[2]! };
}

export async function advanceAudioMaster(ctx: PictureContext, asset: Asset, picture: string) {
  const costs = audioMasterCosts(),
    editing = pictureMasterCosts();
  const voices: { timestamp: number; duration: number; url: string }[] = [];
  let step = 0;
  for (const [i, scene] of asset.scenes.entries()) {
    const text = scene.voiceover.trim();
    if (!text) continue;
    const tts = await runPictureUtility(
      ctx,
      AUDIO_TTS_MODEL,
      {
        text,
        voice: costs.voice,
        stability: 0.6,
        similarity_boost: 0.75,
        speed: 1,
        previous_text: asset.scenes[i - 1]?.voiceover ?? "",
        next_text: asset.scenes[i + 1]?.voiceover ?? "",
      },
      costs.tts,
    );
    if (tts.status === "pending") return { status: "pending" as const, step };
    step++;
    const normalized = await runPictureUtility(
      ctx,
      AUDIO_NORMALIZE_MODEL,
      {
        audio_url: audioResultUrl(tts.raw),
        integrated_loudness: -16,
        true_peak: -2,
        loudness_range: 7,
      },
      costs.normalize,
    );
    if (normalized.status === "pending") return { status: "pending" as const, step };
    step++;
    const url = audioResultUrl(normalized.raw);
    const metadata = await runPictureUtility(
      ctx,
      PICTURE_METADATA_MODEL,
      { media_url: url },
      editing.metadata,
    );
    if (metadata.status === "pending") return { status: "pending" as const, step };
    step++;
    const duration = verifyAudioDuration(metadata.raw, 1, scene.endMs - scene.startMs);
    voices.push({ timestamp: scene.startMs, duration, url });
  }
  const music = await runPictureUtility(
    ctx,
    AUDIO_MUSIC_MODEL,
    {
      prompt:
        "Original instrumental advertising underscore. No lyrics, no recognizable melodies or artist imitation. Leave space for narration. " +
        asset.audioContinuity.slice(0, 900),
      seconds_total: Math.ceil(asset.durationMs / 1000) + 1,
    },
    costs.music,
  );
  if (music.status === "pending") return { status: "pending" as const, step };
  step++;
  const normalized = await runPictureUtility(
    ctx,
    AUDIO_NORMALIZE_MODEL,
    {
      audio_url: audioResultUrl(music.raw),
      integrated_loudness: voices.length ? -29 : -19,
      true_peak: -3,
      loudness_range: 6,
    },
    costs.normalize,
  );
  if (normalized.status === "pending") return { status: "pending" as const, step };
  step++;
  const musicUrl = audioResultUrl(normalized.raw);
  const musicMetadata = await runPictureUtility(
    ctx,
    PICTURE_METADATA_MODEL,
    { media_url: musicUrl },
    editing.metadata,
  );
  if (musicMetadata.status === "pending") return { status: "pending" as const, step };
  step++;
  verifyAudioDuration(musicMetadata.raw, asset.durationMs, asset.durationMs + 5000);
  const composed = await runPictureUtility(
    ctx,
    PICTURE_COMPOSE_MODEL,
    soundComposition({ picture, music: musicUrl, durationMs: asset.durationMs, voices }),
    editing.compose,
  );
  if (composed.status === "pending") return { status: "pending" as const, step };
  step++;
  const url = trustedFalMediaUrl(
    z.object({ video_url: z.string().url() }).parse(composed.raw).video_url,
  );
  const finalMetadata = await runPictureUtility(
    ctx,
    PICTURE_METADATA_MODEL,
    { media_url: url, extract_frames: true },
    editing.metadata,
  );
  if (finalMetadata.status === "pending") return { status: "pending" as const, step };
  const details = verifyPictureMetadata(finalMetadata.raw, asset.durationMs);
  z.object({
    media: z.object({
      audio: z.object({
        codec: z.string().min(1),
        channels: z.number().int().positive(),
        sample_rate: z.number().int().min(22050),
      }),
    }),
  }).parse(finalMetadata.raw);
  return { status: "complete" as const, step, url, details };
}
