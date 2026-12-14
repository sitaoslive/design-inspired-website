import { visualProfileSchema } from "@/domain/visual-reference";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  getReferenceVisionAvailability,
  setReferenceCreativeUsage,
  analyzeReferenceImage,
  registerLegacyVisualProfile,
} from "./reference-vision.server";
export const getReferenceVisionAvailabilityFn = createServerFn({ method: "GET" }).handler(() =>
  getReferenceVisionAvailability(),
);
export const analyzeReferenceImageFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        referenceId: z.string().uuid(),
        expectedCredits: z.number().int().min(1).max(1000),
      })
      .parse(d),
  )
  .handler(({ data }) => analyzeReferenceImage(data.referenceId, data.expectedCredits));
export const setReferenceCreativeUsageFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ referenceId: z.string().uuid(), enabled: z.boolean() }).parse(d),
  )
  .handler(({ data }) => setReferenceCreativeUsage(data.referenceId, data.enabled));

export const registerLegacyVisualProfileFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        path: z.string().min(1).max(400),
        brandId: z.string().uuid().optional(),
        profile: visualProfileSchema,
      })
      .parse(d),
  )
  .handler(({ data }) => registerLegacyVisualProfile(data));
