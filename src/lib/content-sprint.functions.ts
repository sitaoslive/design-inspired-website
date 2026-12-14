import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { sprintBriefSchema } from "@/domain/content-sprint";
import { getSprintOrders, startSprintCheckout } from "@/services/content-sprint-checkout.server";

export const getSprintOrdersFn = createServerFn({ method: "GET" }).handler(() => getSprintOrders());
export const startSprintCheckoutFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        requestId: z.string().uuid(),
        brief: sprintBriefSchema,
        attribution: z.record(z.string().max(30), z.string().max(100)).optional(),
      })
      .parse(data),
  )
  .handler(({ data }) => startSprintCheckout(data));
