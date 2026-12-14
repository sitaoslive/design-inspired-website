import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  readCustomerDailyIntelligence,
  refreshCustomerDailyIntelligence,
  saveCustomerDailyIntelligence,
} from "./customer-daily-intelligence.server";

export const readCustomerDailyIntelligenceFn = createServerFn({ method: "GET" }).handler(() =>
  readCustomerDailyIntelligence(),
);

export const refreshCustomerDailyIntelligenceFn = createServerFn({ method: "POST" }).handler(() =>
  refreshCustomerDailyIntelligence(),
);

export const saveCustomerDailyIntelligenceFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23) }))
  .handler(({ data }) => saveCustomerDailyIntelligence(data));
