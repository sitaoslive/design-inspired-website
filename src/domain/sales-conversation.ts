import { z } from "zod";
import { redactSensitiveContext } from "@/domain/ai-router";

const rowSchema = z.object({
  body: z.string(),
  draft: z.string().nullable(),
  status: z.string(),
  received_at: z.string(),
});

export function buildSalesConversation(rows: unknown[]) {
  // Inputs are newest first. Only accepted outgoing replies count as historical replies.
  // Provider acceptance is not delivery confirmation.
  return rows
    .slice(0, 8)
    .flatMap((row) => {
      const parsed = rowSchema.safeParse(row);
      if (!parsed.success) return [];
      const { body, draft, status, received_at } = parsed.data;
      return [
        {
          receivedAt: received_at,
          inbound: redactSensitiveContext(body).slice(0, 700),
          acceptedReply:
            status === "sent" && draft ? redactSensitiveContext(draft).slice(0, 700) : null,
        },
      ];
    })
    .toReversed();
}
