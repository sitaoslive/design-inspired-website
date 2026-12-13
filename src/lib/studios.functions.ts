import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  deleteCustomerAsset,
  getCustomerWorkspaceExtras,
  runCustomerStudioJob,
  saveBrandDna,
  submitSupportInquiry,
} from "./studios.server";

export const getCustomerWorkspaceExtrasFn = createServerFn({ method: "GET" }).handler(async () =>
  getCustomerWorkspaceExtras(),
);

export const saveBrandDnaFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        brand_name: z.string().trim().min(1).max(160),
        audience: z.string().trim().max(1000).default(""),
        tone: z.string().trim().max(500).default(""),
        colors: z.string().trim().max(500).default(""),
        visual_style: z.string().trim().max(1000).default(""),
        references_notes: z.string().trim().max(2000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => saveBrandDna(data));

export const runCustomerStudioJobFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        studio: z.string().trim().min(1).max(100),
        title: z.string().trim().min(1).max(200),
        prompt: z.string().trim().min(5).max(8000),
        qualityMode: z.enum(["FAST", "PRO", "CINEMA"]).default("PRO"),
        projectId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) =>
    runCustomerStudioJob({
      studio: data.studio,
      title: data.title,
      prompt: data.prompt,
      qualityMode: data.qualityMode,
      ...(data.projectId ? { projectId: data.projectId } : {}),
    }),
  );

export const deleteCustomerAssetFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ assetId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => deleteCustomerAsset(data.assetId));

export const submitSupportInquiryFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        name: z.string().trim().min(1).max(150),
        email: z.string().trim().email().max(255),
        topic: z.string().trim().min(1).max(100),
        message: z.string().trim().min(5).max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => submitSupportInquiry(data));
