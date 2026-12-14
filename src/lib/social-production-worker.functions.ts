import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { queueSocialProduction } from "./social-production-worker.server";

export const queueSocialProductionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().positive(),
        assetIndex: z.number().int().min(0).max(5),
        maxCredits: z.number().int().positive().max(100000),
        confirmed: z.literal(true),
      })
      .parse(d),
  )
  .handler(({ data }) => queueSocialProduction(data));
