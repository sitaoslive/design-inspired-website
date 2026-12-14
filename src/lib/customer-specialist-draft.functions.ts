import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  listCustomerSpecialistDrafts,
  prepareCustomerSpecialistDraft,
} from "./customer-specialist-draft.server";

export const listCustomerSpecialistDraftsFn = createServerFn({ method: "GET" }).handler(() =>
  listCustomerSpecialistDrafts(),
);

export const prepareCustomerSpecialistDraftFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ taskId: z.string().uuid() }))
  .handler(({ data }) => prepareCustomerSpecialistDraft(data.taskId));
