import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  customerIntelligenceProfileSchema,
  getCustomerIntelligenceProfile,
  resetCustomerIntelligenceProfile,
  saveCustomerIntelligenceProfile,
} from "./customer-intelligence.server";

const profileScope = z.object({ brandId: z.string().uuid().optional() });

export const getCustomerIntelligenceProfileFn = createServerFn({ method: "GET" })
  .inputValidator((d) => profileScope.parse(d))
  .handler(({ data }) => getCustomerIntelligenceProfile(data.brandId));

export const saveCustomerIntelligenceProfileFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        brandId: z.string().uuid().optional(),
        expectedRevision: z.number().int().min(0),
        profile: customerIntelligenceProfileSchema,
      })
      .parse(d),
  )
  .handler(({ data }) =>
    saveCustomerIntelligenceProfile({
      expectedRevision: data.expectedRevision,
      profile: data.profile,
      ...(data.brandId ? { brandId: data.brandId } : {}),
    }),
  );

export const resetCustomerIntelligenceProfileFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        brandId: z.string().uuid().optional(),
        expectedRevision: z.number().int().min(0),
      })
      .parse(d),
  )
  .handler(({ data }) =>
    resetCustomerIntelligenceProfile({
      expectedRevision: data.expectedRevision,
      ...(data.brandId ? { brandId: data.brandId } : {}),
    }),
  );
