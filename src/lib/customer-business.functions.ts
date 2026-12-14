import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import {
  createCustomerBusinessGoal,
  decideCustomerBusinessApproval,
  getCustomerBusinessWorkspace,
  requestCustomerBusinessConnection,
  saveCustomerBusinessProfile,
  sendCustomerBusinessMessage,
  updateCustomerBusinessTask,
} from "./customer-business.server";

const connectorKeySchema = z.enum([
  "google_workspace",
  "shopify",
  "stripe",
  "hubspot",
  "gohighlevel",
  "slack",
  "quickbooks",
  "xero",
  "clickup",
  "meta",
  "mailchimp",
  "apify",
  "fal_ai",
  "ltx_studio",
  "framer",
]);

export const getCustomerBusinessWorkspaceFn = createServerFn({ method: "GET" }).handler(async () =>
  getCustomerBusinessWorkspace(),
);

export const saveCustomerBusinessProfileFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      businessName: z.string().trim().min(1).max(160),
      websiteUrl: z.string().trim().max(2048).default(""),
      industry: z.string().trim().min(1).max(120),
      description: z.string().trim().max(4000).default(""),
      targetCustomer: z.string().trim().max(2000).default(""),
      primaryGoal: z.string().trim().max(1000).default(""),
      companySize: z.string().trim().max(80).default(""),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .default("USD"),
      timezone: z.string().trim().min(1).max(80).default("America/Bogota"),
    }),
  )
  .handler(async ({ data }) => saveCustomerBusinessProfile(data));

export const createCustomerBusinessGoalFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      title: z.string().trim().min(1).max(180),
      description: z.string().trim().max(2000).default(""),
      metric: z.string().trim().max(120).default(""),
      targetValue: z.number().finite().nonnegative().optional(),
      dueDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
    }),
  )
  .handler(async ({ data }) =>
    createCustomerBusinessGoal({
      title: data.title,
      description: data.description,
      metric: data.metric,
      priority: data.priority,
      ...(data.targetValue === undefined ? {} : { targetValue: data.targetValue }),
      ...(data.dueDate === undefined ? {} : { dueDate: data.dueDate }),
    }),
  );

export const sendCustomerBusinessMessageFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      message: z.string().trim().min(1).max(4000),
      conversationId: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ data }) =>
    sendCustomerBusinessMessage({
      message: data.message,
      ...(data.conversationId === undefined ? {} : { conversationId: data.conversationId }),
    }),
  );

export const updateCustomerBusinessTaskFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      taskId: z.string().uuid(),
      status: z.enum(["in_progress", "completed", "cancelled"]),
    }),
  )
  .handler(async ({ data }) => updateCustomerBusinessTask(data));

export const decideCustomerBusinessApprovalFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      approvalId: z.string().uuid(),
      decision: z.enum(["approved", "rejected"]),
      note: z.string().trim().max(1000).default(""),
    }),
  )
  .handler(async ({ data }) => decideCustomerBusinessApproval(data));

export const requestCustomerBusinessConnectionFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ providerKey: connectorKeySchema }))
  .handler(async ({ data }) => requestCustomerBusinessConnection(data.providerKey));
