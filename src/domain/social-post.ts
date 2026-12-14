import { z } from "zod";
export const socialChannelSchema = z.enum(["instagram", "youtube"]);
export const socialDraftSchema = z
  .object({
    channel: socialChannelSchema,
    title: z.string().trim().min(1).max(100),
    caption: z.string().trim().min(1).max(2200),
    assetUrl: z.string().url().max(2000),
    campaign: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9 _.-]{1,100}$/),
    privacy: z.enum(["public", "unlisted", "private"]),
    madeForKids: z.boolean(),
    syntheticMedia: z.boolean(),
    scheduledFor: z.string().datetime(),
  })
  .strict()
  .refine(
    (draft) => draft.channel !== "instagram" || draft.privacy === "public",
    "Instagram reels are public.",
  );
export type SocialDraft = z.infer<typeof socialDraftSchema>;

export function approvedMediaUrl(raw: string, configuredOrigin: string): string | null {
  try {
    const url = new URL(raw);
    const origin = new URL(configuredOrigin);
    if (
      origin.protocol !== "https:" ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash ||
      origin.username ||
      origin.password ||
      url.origin !== origin.origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.startsWith("/approved/") ||
      !/^\/approved\/[a-zA-Z0-9/_-]+\.mp4$/.test(url.pathname)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
