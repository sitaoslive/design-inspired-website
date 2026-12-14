import { visualProfileSchema } from "@/domain/visual-reference";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createCustomerProductionBible,
  listCinemaPlans,
  listCinemaRenders,
  submitCinemaRender,
  checkCinemaRender,
  saveCinemaScene,
  deleteCustomerAsset,
  extractBrandDnaFromWebsite,
  getCustomerWorkspaceExtras,
  pollStudioMediaJob,
  regenerateCustomerBibleScene,
  runCustomerStudioJob,
  saveBrandDna,
  saveBrandDiscovery,
  submitSupportInquiry,
  uploadBrandMaterial,
  listBrandMaterials,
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
        expectedCredits: z.number().int().min(1).max(1000),
        title: z.string().trim().min(1).max(200),
        prompt: z.string().trim().min(5).max(8000),
        qualityMode: z.enum(["FAST", "PRO", "CINEMA"]).default("PRO"),
        projectId: z.string().uuid().optional(),
        brandId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) =>
    runCustomerStudioJob({
      studio: data.studio,
      expectedCredits: data.expectedCredits,
      title: data.title,
      prompt: data.prompt,
      qualityMode: data.qualityMode,
      ...(data.projectId ? { projectId: data.projectId } : {}),
      ...(data.brandId ? { brandId: data.brandId } : {}),
    }),
  );

export const deleteCustomerAssetFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ assetId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => deleteCustomerAsset(data.assetId));

export const createCustomerBibleFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        title: z.string().trim().min(1).max(200),
        aspectRatio: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
        brief: z.string().trim().min(5).max(4000),
        brandId: z.string().uuid().optional(),
        referenceIds: z.array(z.string().uuid()).max(6).optional(),
        visualIdentity: z.object({
          characterIdentity: z.string().max(500).default(""),
          productIdentity: z.string().max(500).default(""),
          environment: z.string().max(500).default(""),
          lighting: z.string().max(300).default("Cinematic warm key light"),
          colorGrading: z.string().max(300).default("Deep onyx and signature orange highlights"),
          cameraLanguage: z.string().max(300).default("Slow anamorphic dolly"),
        }),
      })
      .parse(d),
  )
  .handler(async ({ data }) => createCustomerProductionBible(data));

export const regenerateCustomerSceneFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        bibleId: z.string().uuid(),
        sceneNumber: z.number().int().min(1).max(20),
        feedback: z.string().trim().min(2).max(1000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => regenerateCustomerBibleScene(data));

export const submitSupportInquiryFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        name: z.string().trim().min(1).max(150),
        email: z.string().trim().email().max(255),
        topic: z.string().trim().min(1).max(100),
        message: z.string().trim().min(5).max(4000),
        requestId: z.string().uuid().optional(),
        attribution: z.record(z.string().max(30), z.string().max(100)).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => submitSupportInquiry(data));

export const extractBrandDnaFromWebsiteFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        websiteUrl: z.string().url().max(400),
        websiteText: z.string().max(1400).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => extractBrandDnaFromWebsite(data.websiteUrl, data.websiteText));

export const pollStudioMediaJobFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        provider: z.enum(["ltx_studio", "fal_ai"]),
        jobId: z.string().min(1).max(200),
        modelId: z.string().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => pollStudioMediaJob(data));

export const uploadBrandMaterialFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        fileName: z.string().min(1).max(120),
        mimeType: z.string().min(1).max(80),
        base64Data: z.string().min(1).max(6_990_508),
        visualProfile: visualProfileSchema.optional(),
        brandId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => uploadBrandMaterial(data));

export const saveBrandDiscoveryFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        industry: z.string().trim().min(1).max(160),
        answers: z
          .record(z.string().max(80), z.string().max(2000))
          .refine((a) => Object.keys(a).length <= 30),
      })
      .parse(d),
  )
  .handler(async ({ data }) => saveBrandDiscovery(data));

export const listBrandMaterialsFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ brandId: z.string().uuid().optional() }).parse(d))
  .handler(({ data }) => listBrandMaterials(data.brandId));

export const listCinemaPlansFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ brandId: z.string().uuid().optional() }).parse(d))
  .handler(({ data }) => listCinemaPlans(data.brandId));
export const saveCinemaSceneFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        bibleId: z.string().uuid(),
        sceneNumber: z.number().int().min(1).max(20),
        revision: z.number().int().positive(),
        prompt: z.string().trim().min(1).max(8000),
        durationSec: z.number().int().min(1).max(60),
        approved: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data }) => saveCinemaScene(data));

export const listCinemaRendersFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ bibleId: z.string().uuid() }).parse(d))
  .handler(({ data }) => listCinemaRenders(data.bibleId));
export const submitCinemaRenderFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        bibleId: z.string().uuid(),
        sceneNumber: z.number().int().min(1).max(20),
        revision: z.number().int().positive(),
        expectedCredits: z.number().int().min(1).max(1000),
      })
      .parse(d),
  )
  .handler(({ data }) => submitCinemaRender(data));
export const checkCinemaRenderFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(({ data }) => checkCinemaRender(data.jobId));
