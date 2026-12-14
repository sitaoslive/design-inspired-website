import { createServerFn } from "@tanstack/react-start";
import { listPaidDeliveryJobs, runPaidDeliveryJobs } from "./paid-delivery.server";
export const listPaidDeliveryJobsFn = createServerFn({ method: "GET" }).handler(() =>
  listPaidDeliveryJobs(),
);
export const runPaidDeliveryJobsFn = createServerFn({ method: "POST" }).handler(() =>
  runPaidDeliveryJobs(),
);
