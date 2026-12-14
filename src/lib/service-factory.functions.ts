import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { listProjectWorkflow, completeProjectWorkflowStep } from "./service-factory.server";
export const listProjectWorkflowFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(({ data }) => listProjectWorkflow(data.projectId));
export const completeProjectWorkflowStepFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ stepId: z.string().uuid(), note: z.string().trim().min(1).max(2000) }).parse(d),
  )
  .handler(({ data }) => completeProjectWorkflowStep(data.stepId, data.note));
