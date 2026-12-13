import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  decideNexusTaskGraph,
  getMuseWorkspaceState,
  sendMuseMessage,
} from "./muse.server";

export const getMuseStateFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ conversationId: z.string().uuid().optional() }).optional().parse(d))
  .handler(async ({ data }) => getMuseWorkspaceState(data?.conversationId));

export const sendMuseMessageFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        conversationId: z.string().uuid().optional(),
        mode: z.enum(["ASK", "PLAN", "EXECUTE"]),
        message: z.string().trim().min(1).max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data }) =>
    sendMuseMessage({
      mode: data.mode,
      message: data.message,
      ...(data.conversationId ? { conversationId: data.conversationId } : {}),
    }),
  );

export const decideNexusGraphFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ graphId: z.string().uuid(), decision: z.enum(["approve", "cancel"]) }).parse(d),
  )
  .handler(async ({ data }) => decideNexusTaskGraph(data.graphId, data.decision));
