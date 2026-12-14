import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { inspectOwnedRenderedImage } from "./rendered-quality.server";

export const inspectOwnedRenderedImageFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ renderId: z.string().uuid() }).parse(d))
  .handler(({ data }) => inspectOwnedRenderedImage(data.renderId));
