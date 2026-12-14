import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { renderSocialImage, readSocialImageJob } from "./social-image-render.server";

export const renderSocialImageFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        assetIndex: z.number().int().min(0).max(5),
        unitKey: z.string().regex(/^(slide-\d+|scene-\d+-(start|end))$/),
        expectedCredits: z.number().int().min(1).max(1000),
      })
      .parse(d),
  )
  .handler(({ data }) => renderSocialImage(data));
export const readSocialImageJobFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(({ data }) => readSocialImageJob(data.id));
