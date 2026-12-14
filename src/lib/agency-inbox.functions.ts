import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { listAgencyInbox, sendAgencyDraft } from "./agency-inbox.server";
export const listAgencyInboxFn = createServerFn({ method: "GET" }).handler(() => listAgencyInbox());
export const sendAgencyDraftFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ id: z.string().uuid(), reply: z.string().trim().min(1).max(800) }).parse(d),
  )
  .handler(({ data }) => sendAgencyDraft(data.id, data.reply));
