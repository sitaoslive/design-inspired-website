import { z } from "zod";

export const inboundSchema = z
  .object({
    channel: z.enum(["instagram", "instagram_comment", "messenger", "whatsapp"]),
    externalId: z.string().min(1).max(250),
    senderId: z.string().regex(/^\d{1,40}$/),
    accountId: z.string().regex(/^\d{1,40}$/),
    text: z.string().trim().min(1).max(4000),
    receivedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type AgencyInbound = z.infer<typeof inboundSchema>;
export const replyDraftSchema = z
  .object({
    intent: z.enum([
      "sales",
      "support",
      "onboarding",
      "complaint",
      "refund",
      "custom_project",
      "other",
    ]),
    reply: z.string().min(3).max(800),
    needsOwner: z.boolean(),
    reason: z.string().max(300),
  })
  .strict();

export function canReplyWithinWindow(receivedAt: string, now = Date.now()) {
  const age = now - Date.parse(receivedAt);
  return Number.isFinite(age) && age >= 0 && age < 23.5 * 3600000;
}
export function isOptOut(text: string) {
  return /^(stop|unsubscribe|cancel subscription to messages|no more messages|no me escriban|no me escribas|baja|dejar de recibir mensajes)[.!\s]*$/i.test(
    text.trim(),
  );
}

export function safeInstantReply(text: string, channel: AgencyInbound["channel"]) {
  const t = text.trim().toLowerCase();
  // Only narrow, non-financial intents are auto-sent; arbitrary AI replies are drafts.
  if (channel === "instagram_comment") return null;
  if (/^(hi|hey|hello|good morning|good afternoon)[!.\s]*$/.test(t))
    return "Hi! I'm Trinity, the studio's virtual assistant. What are you working on right now — a website, content for your brand, or something else?";
  if (/^(hola|buenos d[ií]as|buenas tardes)[!.\s]*$/.test(t))
    return "¡Hola! Soy Trinity, la asistente virtual del estudio. ¿Qué estás creando: una página web, contenido para tu marca o algo diferente?";
  if (/^(thanks|thank you)[!.\s]*$/.test(t))
    return "You're very welcome! If you need anything else, I'm here.";
  if (/^(gracias|muchas gracias)[!.\s]*$/.test(t))
    return "¡Con mucho gusto! Si necesitas algo más, aquí estoy.";
  return null;
}
