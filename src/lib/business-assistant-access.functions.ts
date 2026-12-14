import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  getBusinessAssistantAccess,
  getAdminBusinessAssistantAccess,
  saveAdminBusinessAssistantAccess,
} from "./business-assistant-access.server";

export const getBusinessAssistantAccessFn = createServerFn({ method: "GET" }).handler(() =>
  getBusinessAssistantAccess(),
);

export const getAdminBusinessAssistantAccessFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ userId: z.string().uuid() }))
  .handler(({ data }) => getAdminBusinessAssistantAccess(data.userId));

export const saveAdminBusinessAssistantAccessFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      userId: z.string().uuid(),
      monthlyRequests: z.number().int().min(1).max(10000),
      days: z.number().int().min(1).max(365),
      reason: z.string().trim().min(1).max(500),
      revoke: z.boolean(),
    }),
  )
  .handler(({ data }) => saveAdminBusinessAssistantAccess(data));
