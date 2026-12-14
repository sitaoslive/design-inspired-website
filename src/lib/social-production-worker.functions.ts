import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  queueSocialProduction,
  readSocialProductionBatch,
} from "./social-production-worker.server";

export const queueSocialProductionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().positive(),
        assetIndex: z.number().int().min(0).max(5),
        maxCredits: z.number().int().positive().max(100000),
        assemblePicture: z.boolean().optional(),
        finishAudio: z.boolean().optional(),
        allowCorrection: z.boolean().optional(),
        confirmed: z.literal(true),
      })
      .parse(d),
  )
  .handler(({ data }) => queueSocialProduction(data));

export const readSocialProductionBatchFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(({ data }) => readSocialProductionBatch(data.id));
