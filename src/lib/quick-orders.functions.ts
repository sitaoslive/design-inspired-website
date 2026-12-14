import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { customerBriefSchema } from "@/domain/quick-commerce";
import { listQuickOrders, startQuickCheckout, downloadQuickProduct } from "./quick-orders.server";

export const listQuickOrdersFn = createServerFn({ method: "GET" }).handler(() => listQuickOrders());
export const startQuickCheckoutFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        requestId: z.string().uuid(),
        offerCode: z.enum(["social_starter", "website_express"]),
        expectedPriceCents: z.number().int().positive(),
        brief: customerBriefSchema,
        campaignId: z.string().uuid().optional(),
        confirmed: z.literal(true),
      })
      .parse(d),
  )
  .handler(({ data }) => startQuickCheckout(data));
export const downloadQuickProductFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ orderId: z.string().uuid() }).parse(d))
  .handler(({ data }) => downloadQuickProduct(data.orderId));
