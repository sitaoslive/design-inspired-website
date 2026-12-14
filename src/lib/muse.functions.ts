import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createMuseGmailDraft,
  decideNexusTaskGraph,
  fetchMuseGmailInbox,
  getMuseWorkspaceState,
  getMuseBusinessSnapshot,
  runMuseInternalAction,
  getNexusExecutionDetails,
  checkNexusProviderResult,
  resolveNexusProviderResult,
  resumeNexusRemaining,
  recoverNexusOutcome,
  sendMuseMessage,
} from "./muse.server";

export const getMuseStateFn = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z.object({ conversationId: z.string().uuid().optional() }).optional().parse(d),
  )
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

export const fetchMuseGmailInboxFn = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({ query: z.string().max(200).optional() })
      .optional()
      .parse(d),
  )
  .handler(async ({ data }) => fetchMuseGmailInbox(data?.query));

export const createMuseGmailDraftFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        to: z.string().email(),
        subject: z.string().trim().min(1).max(200),
        body: z.string().trim().min(1).max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => createMuseGmailDraft(data));

export const getNexusExecutionDetailsFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ graphId: z.string().uuid() }).parse(d))
  .handler(({ data }) => getNexusExecutionDetails(data.graphId));
export const recoverNexusOutcomeFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ graphId: z.string().uuid() }).parse(d))
  .handler(({ data }) => recoverNexusOutcome(data.graphId));

export const checkNexusProviderResultFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ graphId: z.string().uuid(), nodeId: z.string().uuid() }).parse(d),
  )
  .handler(({ data }) => checkNexusProviderResult(data.graphId, data.nodeId));

export const resolveNexusProviderResultFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        graphId: z.string().uuid(),
        nodeId: z.string().uuid(),
        costCents: z.number().int().min(0).max(100000000),
        evidence: z.string().trim().min(3).max(500),
      })
      .parse(d),
  )
  .handler(({ data }) => resolveNexusProviderResult(data));
export const resumeNexusRemainingFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ graphId: z.string().uuid() }).parse(d))
  .handler(({ data }) => resumeNexusRemaining(data.graphId));

export const getMuseBusinessSnapshotFn = createServerFn({ method: "GET" }).handler(() =>
  getMuseBusinessSnapshot(),
);
export const runMuseInternalActionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        requestId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
        action: z.enum(["snapshot", "daily_review", "prepare_drafts"]),
        limit: z.number().int().min(1).max(5),
      })
      .parse(d),
  )
  .handler(({ data }) => runMuseInternalAction(data));
