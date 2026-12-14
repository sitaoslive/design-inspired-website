import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readSocialMotionJob, renderSocialMotion } from "./social-motion.server";

export const renderSocialMotionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().positive(),
        assetIndex: z.number().int().min(0).max(5),
        sceneKey: z.string().regex(/^scene-\d+$/),
        expectedCredits: z.number().int().min(1).max(1000),
        confirmedFrames: z.literal(true),
      })
      .parse(d),
  )
  .handler(({ data }) => renderSocialMotion(data));
export const readSocialMotionJobFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(({ data }) => readSocialMotionJob(data.id));
