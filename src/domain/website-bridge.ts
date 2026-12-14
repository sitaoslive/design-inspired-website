import { z } from "zod";

export const websiteBridgeSchema = z
  .object({
    source: z.literal("trinity_ad"),
    requestId: z.string().uuid(),
    name: z.string().trim().min(1).max(150),
    email: z.string().trim().email().max(254),
    topic: z.string().trim().min(1).max(100),
    message: z.string().trim().min(5).max(4000),
    attribution: z.record(z.string(), z.string().max(200)),
  })
  .strict();

export function websiteBridgeEnabled(settings: {
  enabled: string | undefined;
  secret: string | undefined;
  owner: string | undefined;
}) {
  return (
    settings.enabled === "true" &&
    Boolean(settings.secret && settings.secret.length >= 32 && settings.owner)
  );
}
