import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { knowledgeFactsSchema } from "@/domain/brand-knowledge";
import {
  getBrandKnowledge,
  saveBrandKnowledge,
  getBrandKnowledgeSuggestions,
} from "./brand-knowledge.server";
export const getBrandKnowledgeFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ brandId: z.string().uuid().optional() }).parse(d))
  .handler(({ data }) => getBrandKnowledge(data.brandId));
export const saveBrandKnowledgeFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        brandId: z.string().uuid().optional(),
        revision: z.number().int().nonnegative(),
        facts: knowledgeFactsSchema,
      })
      .parse(d),
  )
  .handler(({ data }) => saveBrandKnowledge(data));

export const getBrandKnowledgeSuggestionsFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ brandId: z.string().uuid().optional() }).parse(d))
  .handler(({ data }) => getBrandKnowledgeSuggestions(data.brandId));
