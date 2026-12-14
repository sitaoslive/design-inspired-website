import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  listCustomerBrands,
  saveCustomerBrand,
  linkCustomerProjectBrand,
} from "./customer-brands.server";
export const listCustomerBrandsFn = createServerFn({ method: "GET" }).handler(() =>
  listCustomerBrands(),
);
export const saveCustomerBrandFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid().optional(),
        brand_name: z.string().trim().min(1).max(160),
        audience: z.string().max(1000),
        tone: z.string().max(500),
        colors: z.string().max(500),
        visual_style: z.string().max(1000),
        references_notes: z.string().max(2000),
        industry: z.string().trim().min(1).max(160),
        answers: z
          .record(z.string().max(80), z.string().max(2000))
          .refine((a) => Object.keys(a).length <= 30),
      })
      .parse(d),
  )
  .handler(({ data }) => saveCustomerBrand({ ...data, ...(data.id ? { id: data.id } : {}) }));
export const linkCustomerProjectBrandFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ projectId: z.string().uuid(), brandId: z.string().uuid() }).parse(d),
  )
  .handler(({ data }) => linkCustomerProjectBrand(data));
