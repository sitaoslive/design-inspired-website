import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  cancelInstagramPublication,
  listInstagramPublications,
  queueInstagramPublication,
} from "./instagram-publication.server";

export const listInstagramPublicationsFn = createServerFn({ method: "GET" }).handler(() =>
  listInstagramPublications(),
);
export const queueInstagramPublicationFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        assetId: z.string().uuid(),
        revision: z.number().int().positive(),
        assetIndex: z.number().int().min(0).max(5),
        mediaUrls: z.array(z.string().url().max(2000)).min(1).max(10),
        caption: z.string().min(1).max(2200),
        scheduledAt: z.string().datetime(),
        confirmedFinalMedia: z.literal(true),
      })
      .parse(d),
  )
  .handler(({ data }) => queueInstagramPublication(data));
export const cancelInstagramPublicationFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(({ data }) => cancelInstagramPublication(data.id));
