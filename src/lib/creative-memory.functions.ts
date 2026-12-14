import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { saveAssetReview } from "./creative-memory.server";
export const saveAssetReviewFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        status: z.enum(["approved", "rejected", "unreviewed"]),
        scope: z.enum(["none", "project", "brand"]),
        feedback: z.string().trim().max(1500),
      })
      .parse(d),
  )
  .handler(({ data }) => saveAssetReview(data));
