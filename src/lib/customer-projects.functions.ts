import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSaasFunnelSummary, recordFunnelEvent } from "./funnel.server";
import {
  createCustomerProject,
  deleteCustomerProject,
  listCustomerProjects,
  updateCustomerStudioProgress,
} from "./customer-projects.server";

export const trackFunnelEventFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        eventType: z.enum(["planner_visit", "plan_generated", "signup", "plan_switch"]),
        userId: z.string().uuid().optional(),
        planSlug: z.string().max(100).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => recordFunnelEvent(data));

export const getSaasFunnelSummaryFn = createServerFn({ method: "GET" }).handler(async () =>
  getSaasFunnelSummary(),
);

export const listCustomerProjectsFn = createServerFn({ method: "GET" }).handler(async () =>
  listCustomerProjects(),
);

export const createCustomerProjectFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        title: z.string().trim().min(1).max(200),
        brandName: z.string().trim().min(1).max(160),
        brandId: z.string().uuid().optional(),
        bestFitStudio: z.string().trim().min(1).max(100),
        goals: z.string().trim().max(4000).default(""),
        recommendedStudios: z.array(z.string()).optional(),
        planJson: z
          .object({
            concept: z.string().optional(),
            phases: z
              .array(
                z.object({
                  name: z.string(),
                  deliverables: z.array(z.string()),
                }),
              )
              .optional(),
            nextStep: z.string().optional(),
          })
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => createCustomerProject(data));

export const updateCustomerStudioProgressFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        projectId: z.string().uuid(),
        studioName: z.string().min(1).max(100),
        status: z.enum(["not_started", "in_progress", "completed"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => updateCustomerStudioProgress(data));

export const deleteCustomerProjectFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => deleteCustomerProject(data.projectId));
