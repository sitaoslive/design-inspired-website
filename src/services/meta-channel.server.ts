import { z } from "zod";
import { extractChannelMessages, isOptOut, type Channel } from "@/domain/channel-sales";
import { getConsoleAdminClient } from "./supabase-console.server";

const accounts = () => ({
  whatsapp: process.env["TRINITY_WHATSAPP_PHONE_ID"] ?? "",
  messenger: process.env["TRINITY_MESSENGER_PAGE_ID"] ?? "",
  instagram: process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"] ?? "",
});

export async function verifyMetaSignature(
  body: Uint8Array<ArrayBuffer>,
  signature: string,
  secret: string,
) {
  if (!/^sha256=[a-f0-9]{64}$/.test(signature) || !secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, body));
  const actual = Uint8Array.from(signature.slice(7).match(/../g) ?? [], (x) => parseInt(x, 16));
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= (expected[i] ?? 0) ^ (actual[i] ?? 0);
  return diff === 0;
}

async function boundedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 512000) throw new Error("Body too large");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

export async function handleMetaWebhook(request: Request) {
  const secret = process.env["TRINITY_META_APP_SECRET"];
  const verify = process.env["TRINITY_META_VERIFY_TOKEN"];
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (process.env["TRINITY_META_INBOX_ENABLED"] !== "true" || !secret || !verify || !owner)
    return new Response("Unavailable", { status: 503 });
  if (request.method === "GET") {
    const query = new URL(request.url).searchParams;
    return query.get("hub.mode") === "subscribe" &&
      query.get("hub.verify_token") === verify &&
      query.get("hub.challenge")
      ? new Response(query.get("hub.challenge"), { status: 200 })
      : new Response("Forbidden", { status: 403 });
  }
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await boundedBody(request);
  } catch {
    return new Response("Invalid body", { status: 400 });
  }
  if (!(await verifyMetaSignature(body, request.headers.get("x-hub-signature-256") ?? "", secret)))
    return new Response("Forbidden", { status: 403 });
  try {
    const raw: unknown = JSON.parse(new TextDecoder().decode(body));
    const messages = extractChannelMessages(raw, accounts());
    const db = getConsoleAdminClient();
    // The new channel inbox owns direct messages. The older concierge can capture only comments.
    if (process.env["TRINITY_INBOX_ENABLED"] === "true") {
      const { ingestMetaInbound } = await import("@/lib/agency-inbox.server");
      await ingestMetaInbound(db, raw, true);
    }
    for (const msg of messages) {
      const saved = await db.rpc("capture_trinity_channel_message", {
        p_owner: owner,
        p_channel: msg.channel,
        p_account: msg.account,
        p_sender: msg.sender,
        p_external: msg.external,
        p_body: msg.body,
        p_received: msg.receivedAt,
        p_opt_out: isOptOut(msg.body),
      });
      if (saved.error) throw new Error("Capture failed");
    }
    return new Response("OK");
  } catch {
    return new Response("Webhook requires retry", { status: 503 });
  }
}

export function channelConfigured(channel: Channel) {
  const token =
    channel === "whatsapp"
      ? process.env["TRINITY_WHATSAPP_ACCESS_TOKEN"]
      : channel === "messenger"
        ? process.env["TRINITY_MESSENGER_PAGE_TOKEN"]
        : process.env["TRINITY_INSTAGRAM_ACCESS_TOKEN"];
  return Boolean(accounts()[channel] && token && process.env["TRINITY_META_GRAPH_VERSION"]);
}

export async function sendApprovedChannelReply(
  channel: Channel,
  account: string,
  sender: string,
  text: string,
) {
  if (process.env["TRINITY_META_REPLY_ENABLED"] !== "true")
    throw new Error("Reply sending disabled");
  const version = process.env["TRINITY_META_GRAPH_VERSION"] ?? "";
  if (
    !/^v\d+\.\d+$/.test(version) ||
    accounts()[channel] !== account ||
    !/^\d+$/.test(account) ||
    !/^\d+$/.test(sender)
  )
    throw new Error("Account mismatch");
  const token =
    channel === "whatsapp"
      ? process.env["TRINITY_WHATSAPP_ACCESS_TOKEN"]
      : channel === "messenger"
        ? process.env["TRINITY_MESSENGER_PAGE_TOKEN"]
        : process.env["TRINITY_INSTAGRAM_ACCESS_TOKEN"];
  if (!token) throw new Error("Channel credential missing");
  const base =
    channel === "instagram" ? "https://graph.instagram.com/" : "https://graph.facebook.com/";
  const response = await fetch(base + version + "/" + account + "/messages", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(
      channel === "whatsapp"
        ? {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: sender,
            type: "text",
            text: { body: text, preview_url: false },
          }
        : {
            recipient: { id: sender },
            message: { text },
            ...(channel === "messenger" ? { messaging_type: "RESPONSE" } : {}),
          },
    ),
  });
  if (!response.ok) throw new Error("Reply not confirmed");
  const raw: unknown = await response.json();
  return channel === "whatsapp"
    ? (z.object({ messages: z.array(z.object({ id: z.string().min(1) })).length(1) }).parse(raw)
        .messages[0]?.id ?? null)
    : z.object({ message_id: z.string().min(1) }).parse(raw).message_id;
}
