import { serviceWorkflowSchema } from "@/domain/service-workflow";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  getAdminSettings,
  saveAdminOffer,
  saveAdminPlan,
  saveAdminWorkspace,
  saveCustomerAccess,
  listAdminCustomers,
  getAdminCustomer,
  adjustAdminCustomerCredits,
  saveStudioCreditPrice,
} from "./admin-settings.server";
const name = z.string().trim().min(1).max(160);
const price = z.number().int().min(1).max(100000000);
export const getAdminSettingsFn = createServerFn({ method: "GET" }).handler(() =>
  getAdminSettings(),
);
export const saveAdminOfferFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        revision: z.number().int().nonnegative(),
        code: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/),
        name,
        segment: z.enum(["ecommerce", "local_premium", "launch_startup", "any"]),
        priceCents: price,
        costCents: z.number().int().min(0).max(100000000).nullable(),
        billing: z.enum(["one_time", "monthly"]),
        deliveryDays: z.number().int().min(1).max(365).nullable(),
        revisions: z.number().int().min(0).max(50),
        stripePriceId: z
          .string()
          .trim()
          .max(150)
          .refine((s) => !s || /^price_[a-zA-Z0-9]+$/.test(s)),
        active: z.boolean(),
        create: z.boolean(),
        description: z.string().trim().max(2000),
        deliverables: z.array(z.string().trim().min(1).max(300)).max(30),
        intakeRequirements: z.array(z.string().trim().min(1).max(300)).max(30),
        workflow: serviceWorkflowSchema,
      })
      .parse(d),
  )
  .handler(({ data }) => saveAdminOffer(data));
export const saveAdminPlanFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        revision: z.number().int().positive(),
        slug: z.enum(["spark", "director", "studio"]),
        name,
        priceCents: price.nullable(),
        tagline: z.string().max(300),
        features: z.array(z.string().trim().min(1).max(250)).max(30),
        featured: z.boolean(),
        sortOrder: z.number().int().min(0).max(100),
        allowedStudios: z
          .array(
            z.enum([
              "Cinema Studio",
              "Image Studio",
              "Website Studio",
              "Campaign Studio",
              "Social Studio",
              "Sound Lab",
              "3D Studio",
              "AI Creative Director",
              "Creative Director",
            ]),
          )
          .max(9)
          .refine((a) => new Set(a).size === a.length),
        deliveryModel: z.enum(["self_service", "managed", "hybrid"]),
        allowManualQualitySelection: z.boolean(),
        monthlyCredits: z.number().int().min(0).max(100000),
        stripeMonthlyPriceId: z.string().regex(/^(price_[a-zA-Z0-9]+)?$/),
        checkoutEnabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data }) => saveAdminPlan(data));
export const saveAdminWorkspaceFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        name,
        dailyDemoQuota: z.number().int().min(1).max(5),
        dailySendCap: z.number().int().min(1).max(20),
        revenueTargetCents: z.number().int().min(1).max(2000000000),
      })
      .parse(d),
  )
  .handler(({ data }) => saveAdminWorkspace(data));

export const saveCustomerAccessFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        userId: z.string().uuid(),
        planSlug: z.enum(["spark", "director", "studio"]),
        days: z.number().int().min(1).max(365),
        reason: z.string().trim().min(1).max(500),
        revoke: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data }) => saveCustomerAccess(data));

export const listAdminCustomersFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ page: z.number().int().min(1).max(100000) }).parse(d))
  .handler(({ data }) => listAdminCustomers(data.page));
export const getAdminCustomerFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(({ data }) => getAdminCustomer(data.userId));
export const adjustAdminCustomerCreditsFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        userId: z.string().uuid(),
        requestId: z.string().uuid(),
        delta: z
          .number()
          .int()
          .min(-100000)
          .max(100000)
          .refine((n) => n !== 0),
        reason: z.string().trim().min(1).max(500),
      })
      .parse(d),
  )
  .handler(({ data }) => adjustAdminCustomerCredits(data));

export const saveStudioCreditPriceFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        operation: z.string().min(1).max(100),
        credits: z.number().int().min(1).max(1000),
        revision: z.number().int().positive(),
      })
      .parse(d),
  )
  .handler(({ data }) => saveStudioCreditPrice(data));
