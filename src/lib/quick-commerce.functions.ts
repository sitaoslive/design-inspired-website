import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { customerBriefSchema } from "@/domain/quick-commerce";
import { buildQuickProduct, readQuickCommerceOverview } from "./quick-commerce.server";

export const buildQuickProductFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ kind: z.enum(["website", "marketing"]), brief: customerBriefSchema }).parse(d),
  )
  .handler(({ data }) => buildQuickProduct(data));
export const readQuickCommerceOverviewFn = createServerFn({ method: "GET" }).handler(() =>
  readQuickCommerceOverview(),
);
