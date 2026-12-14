import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  listProjectDeliverables,
  stageProjectDeliverable,
  publishProjectDeliverables,
} from "./project-delivery.server";
const project = z.object({ projectId: z.string().uuid() });
export const listProjectDeliverablesFn = createServerFn({ method: "GET" })
  .inputValidator((d) => project.parse(d))
  .handler(({ data }) => listProjectDeliverables(data.projectId));
export const stageProjectDeliverableFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    project
      .extend({
        title: z.string().trim().min(1).max(300),
        mime: z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf", "video/mp4"]),
        base64: z.string().min(4).max(6990508),
      })
      .parse(d),
  )
  .handler(({ data }) => stageProjectDeliverable(data));
export const publishProjectDeliverablesFn = createServerFn({ method: "POST" })
  .inputValidator((d) => project.parse(d))
  .handler(({ data }) => publishProjectDeliverables(data.projectId));
