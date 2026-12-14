import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { getIntegrationsHealth } from "@/services/external-adapters.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  brainEntryInputSchema,
  goalCreateInputSchema,
  lostReasonSchema,
  manualProspectInputSchema,
  messageEditSchema,
  proposalCreateSchema,
  revisionRequestInputSchema,
} from "./console-schemas";
import {
  addProspectContact,
  createManualProspect,
  dismissPaidResearchRecord,
  importPaidResearchRecord,
  listPaidResearchWorkspace,
  qualifyProspect,
  startPaidResearchRun,
  syncPaidResearchRun,
  dispatchN8nResearchRun,
  disqualifyProspect,
  getConsoleHeaderSummary,
  getProspectDetail,
  listProspects,
  queueProspectDemoNow,
  suppressDomainManual,
} from "./console-prospects.server";
import {
  approveAndSendQueueMessage,
  editDraftMessage,
  listQueueItems,
  regenerateQueueDemo,
  retryFailedJob,
  skipQueueMessage,
  triggerDailyQuotaPlanner,
} from "./console-queue.server";
import {
  createProposalAndCheckout,
  generateProjectPortalLink,
  getDashboardData,
  getPipelineData,
  markProspectLost,
  runPaymentsReconciliation,
  searchConsoleWorkspace,
  toggleProjectTimeLog,
} from "./console-pipeline.server";
import {
  createAgentTask,
  createBrainEntry,
  createStudioGoal,
  deleteBrainEntry,
  generateTrinityCeoBriefing,
  getBrainAndGoalsData,
  getDailyOperationsReview,
  runDailyOperationsReview,
  runSpecialistReview,
  getReviewSchedule,
  saveReviewSchedule,
  updateAgentTaskStatus,
  updateStudioGoalProgress,
} from "./console-brain.server";
import {
  approvePortalDeliverable,
  submitProjectIntake,
  getOwnerProjectIntake,
  acceptProjectIntake,
  revokeProjectPortal,
  getPortalProjectByToken,
  submitPortalRevisionRequest,
} from "./portal.server";

export const fetchConsoleHeaderFn = createServerFn({ method: "GET" }).handler(async () =>
  getConsoleHeaderSummary(),
);

export const listProspectsFn = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        status: z.string().optional(),
        segment: z.string().optional(),
        city: z.string().optional(),
        minScore: z.number().optional(),
      })
      .optional()
      .parse(d),
  )
  .handler(async ({ data }) => listProspects(data));

export const getProspectDetailFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ prospectId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => getProspectDetail(data.prospectId));

export const createManualProspectFn = createServerFn({ method: "POST" })
  .inputValidator((d) => manualProspectInputSchema.parse(d))
  .handler(async ({ data }) => createManualProspect(data));

export const queueProspectDemoNowFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ prospectId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => queueProspectDemoNow(data.prospectId));

export const suppressDomainFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ domain: z.string().min(3).max(255) }).parse(d))
  .handler(async ({ data }) => suppressDomainManual(data.domain));

export const disqualifyProspectFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ prospectId: z.string().uuid(), reason: z.string().min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => disqualifyProspect(data.prospectId, data.reason));

export const listQueueFn = createServerFn({ method: "GET" }).handler(async () => listQueueItems());

export const editDraftMessageFn = createServerFn({ method: "POST" })
  .inputValidator((d) => messageEditSchema.parse(d))
  .handler(async ({ data }) => editDraftMessage(data));

export const approveQueueMessageFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ messageId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => approveAndSendQueueMessage(data.messageId));

export const skipQueueMessageFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ messageId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => skipQueueMessage(data.messageId));

export const regenerateQueueDemoFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ messageId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => regenerateQueueDemo(data.messageId));

export const runDailyPlannerFn = createServerFn({ method: "POST" }).handler(async () =>
  triggerDailyQuotaPlanner(),
);

export const retryFailedJobFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => retryFailedJob(data.jobId));

export const getPipelineFn = createServerFn({ method: "GET" }).handler(async () =>
  getPipelineData(),
);

export const createProposalCheckoutFn = createServerFn({ method: "POST" })
  .inputValidator((d) => proposalCreateSchema.extend({ origin: z.string().url() }).parse(d))
  .handler(async ({ data }) => createProposalAndCheckout(data));

export const markProspectLostFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ prospectId: z.string().uuid(), reason: lostReasonSchema }).parse(d),
  )
  .handler(async ({ data }) => markProspectLost(data.prospectId, data.reason));

export const dispatchN8nResearchRunFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        segment: z.string().min(1).max(100),
        query: z.string().min(1).max(300),
        city: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(50).default(10),
      })
      .parse(d),
  )
  .handler(async ({ data }) => dispatchN8nResearchRun(data));

export const listPaidResearchWorkspaceFn = createServerFn({ method: "GET" }).handler(() =>
  listPaidResearchWorkspace(),
);

export const startPaidResearchRunFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        segment: z.enum(["ecommerce", "local_premium", "launch_startup", "agency", "saas"]),
        query: z.string().trim().min(3).max(300),
        city: z.string().trim().max(160).optional(),
        countryCode: z.enum(["us", "co", "mx", "ca", "gb", "au"]),
        limit: z.number().int().min(1).max(50),
      })
      .parse(d),
  )
  .handler(({ data }) => startPaidResearchRun(data));

export const syncPaidResearchRunFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ runId: z.string().min(4).max(120) }).parse(d))
  .handler(({ data }) => syncPaidResearchRun(data.runId));

export const importPaidResearchRecordFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        recordId: z.string().uuid(),
        domain: z.string().trim().min(3).max(255),
        companyName: z.string().trim().min(1).max(200),
      })
      .parse(d),
  )
  .handler(({ data }) => importPaidResearchRecord(data));

export const dismissPaidResearchRecordFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ recordId: z.string().uuid() }).parse(d))
  .handler(({ data }) => dismissPaidResearchRecord(data.recordId));

export const addProspectContactFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        prospectId: z.string().uuid(),
        kind: z.enum(["email", "contact_form", "linkedin_company", "instagram_business"]),
        value: z.string().trim().min(1).max(500),
        sourceUrl: z.string().url().max(2048),
      })
      .parse(d),
  )
  .handler(({ data }) => addProspectContact(data));

export const qualifyProspectFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        prospectId: z.string().uuid(),
        offerCode: z.string().trim().min(1).max(80),
        designScore: z.number().int().min(1).max(5),
        opportunityScore: z.number().int().min(1).max(5),
        rationale: z.string().trim().min(10).max(2000),
      })
      .parse(d),
  )
  .handler(({ data }) => qualifyProspect(data));

export const generateProjectPortalLinkFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ projectId: z.string().uuid(), origin: z.string().url() }).parse(d),
  )
  .handler(async ({ data }) => generateProjectPortalLink(data.projectId, data.origin));

export const getDashboardFn = createServerFn({ method: "GET" }).handler(async () =>
  getDashboardData(),
);

export const reconcilePaymentsFn = createServerFn({ method: "POST" }).handler(async () =>
  runPaymentsReconciliation(),
);

export const toggleProjectTimerFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ projectId: z.string().uuid(), action: z.enum(["start", "stop"]) }).parse(d),
  )
  .handler(async ({ data }) => toggleProjectTimeLog(data.projectId, data.action));

export const getBrainAndGoalsFn = createServerFn({ method: "GET" }).handler(async () =>
  getBrainAndGoalsData(),
);

export const createBrainEntryFn = createServerFn({ method: "POST" })
  .inputValidator((d) => brainEntryInputSchema.parse(d))
  .handler(async ({ data }) => createBrainEntry(data));

export const createStudioGoalFn = createServerFn({ method: "POST" })
  .inputValidator((d) => goalCreateInputSchema.parse(d))
  .handler(async ({ data }) => createStudioGoal(data));

export const deleteBrainEntryFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ entryId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => deleteBrainEntry(data.entryId));

export const updateStudioGoalFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        goalId: z.string().uuid(),
        currentValue: z.number().min(0),
        status: z.enum(["active", "achieved", "paused", "archived"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => updateStudioGoalProgress(data));

export const runCeoBriefingFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ prompt: z.string().min(1).max(2000) }).parse(d))
  .handler(async ({ data }) => generateTrinityCeoBriefing(data.prompt));

export const createAgentTaskFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        agent: z.enum(["trinity_ceo", "researcher", "demo_director", "closer", "delivery_lead"]),
        title: z.string().trim().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => createAgentTask(data));

export const updateAgentTaskStatusFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        taskId: z.string().uuid(),
        status: z.enum(["queued", "running", "completed", "failed"]),
        resultSummary: z.string().max(1000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => updateAgentTaskStatus(data));

export const getPortalProjectFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().min(16).max(256) }).parse(d))
  .handler(async ({ data }) => getPortalProjectByToken(data.token));

export const approvePortalDeliverableFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ token: z.string().min(16).max(256), deliverableId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => approvePortalDeliverable(data.token, data.deliverableId));

export const submitPortalRevisionFn = createServerFn({ method: "POST" })
  .inputValidator((d) => revisionRequestInputSchema.parse(d))
  .handler(async ({ data }) => submitPortalRevisionRequest(data));

export const searchConsoleWorkspaceFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ query: z.string().trim().min(1).max(120) }).parse(d))
  .handler(async ({ data }) => searchConsoleWorkspace(data.query));

export const getIntegrationSetupFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner")
    throw new Error("Integration setup is available to the workspace owner.");
  return getIntegrationsHealth();
});

export const getDailyOperationsReviewFn = createServerFn({ method: "GET" }).handler(() =>
  getDailyOperationsReview(),
);
export const runDailyOperationsReviewFn = createServerFn({ method: "POST" }).handler(() =>
  runDailyOperationsReview(),
);

export const submitProjectIntakeFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        token: z.string().regex(/^[a-f0-9]{64}$/),
        brief: z.string().trim().min(1).max(5000),
        answers: z.array(z.string().trim().min(1).max(2000)).max(30),
        expectedVersion: z.number().int().min(0),
      })
      .parse(d),
  )
  .handler(({ data }) => submitProjectIntake(data));
export const getOwnerProjectIntakeFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(({ data }) => getOwnerProjectIntake(data.projectId));
export const acceptProjectIntakeFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ projectId: z.string().uuid(), version: z.number().int().positive() }).parse(d),
  )
  .handler(({ data }) => acceptProjectIntake(data.projectId, data.version));
export const revokeProjectPortalFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(({ data }) => revokeProjectPortal(data.projectId));

export const runSpecialistReviewFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ taskId: z.string().uuid() }).parse(d))
  .handler(({ data }) => runSpecialistReview(data.taskId));

export const getReviewScheduleFn = createServerFn({ method: "GET" }).handler(() =>
  getReviewSchedule(),
);
export const saveReviewScheduleFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23) }).parse(d),
  )
  .handler(({ data }) => saveReviewSchedule(data));
