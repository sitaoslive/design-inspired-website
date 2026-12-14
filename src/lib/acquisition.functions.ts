import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { acquisitionRowsSchema } from "@/domain/acquisition";
import {
  importAcquisition,
  queueAcquisition,
  listAcquisition,
  uploadAcquisitionDemo,
} from "./acquisition.server";
export const importAcquisitionFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ requestId: z.string().uuid(), rows: acquisitionRowsSchema }).parse(d),
  )
  .handler(({ data }) => importAcquisition(data));
export const queueAcquisitionFn = createServerFn({ method: "POST" }).handler(() =>
  queueAcquisition(),
);
export const listAcquisitionFn = createServerFn({ method: "GET" }).handler(() => listAcquisition());
export const uploadAcquisitionDemoFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        demoId: z.string().uuid(),
        mime: z.enum(["image/png", "image/jpeg", "image/webp", "video/mp4"]),
        base64: z
          .string()
          .max(7000000)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/),
        score: z.number().min(0.8).max(1),
      })
      .parse(d),
  )
  .handler(({ data }) => uploadAcquisitionDemo(data));
