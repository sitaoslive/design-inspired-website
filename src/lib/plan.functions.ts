import { createServerFn } from "@tanstack/react-start";
import { planInputSchema } from "./plan-schema";
import { createPlan } from "./plan.server";

export const generatePlan = createServerFn({ method: "POST" })
  .inputValidator((d) => planInputSchema.parse(d))
  .handler(async ({ data }) => createPlan(data));
