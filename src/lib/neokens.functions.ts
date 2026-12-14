import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  clearWorkspaceAiCache,
  disconnectNeokensGateway,
  getModelCommandCentreData,
  runNeokensWizardSmokeTest,
  setEmergencySpendingStop,
  testAndSyncNeokens,
  updateNeokensRoutingAndBudget,
} from "./neokens.server";

export const getModelCommandCentreFn = createServerFn({ method: "GET" }).handler(async () =>
  getModelCommandCentreData(),
);

export const testAndSyncNeokensFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({ overrideKey: z.string().max(300).optional() })
      .optional()
      .parse(d),
  )
  .handler(async ({ data }) => testAndSyncNeokens(data?.overrideKey));

export const runNeokensSmokeTestFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({ modelId: z.string().min(1).max(200), overrideKey: z.string().max(300).optional() })
      .parse(d),
  )
  .handler(async ({ data }) => runNeokensWizardSmokeTest(data.modelId, data.overrideKey));

export const disconnectNeokensFn = createServerFn({ method: "POST" }).handler(async () =>
  disconnectNeokensGateway(),
);

export const updateNeokensRoutingFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        defaultRoutingMode: z.enum(["economy", "balanced", "premium", "manual"]),
        manualModelId: z.string().max(200).optional(),
        dailyLimitCents: z.number().int().min(0),
        weeklyLimitCents: z.number().int().min(0),
        monthlyLimitCents: z.number().int().min(0),
      })
      .parse(d),
  )
  .handler(async ({ data }) => updateNeokensRoutingAndBudget(data));

export const clearWorkspaceAiCacheFn = createServerFn({ method: "POST" }).handler(async () =>
  clearWorkspaceAiCache(),
);

export const setEmergencyStopFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data }) => setEmergencySpendingStop(data.enabled));
