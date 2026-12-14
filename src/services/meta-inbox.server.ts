import { z } from "zod";
import { inboundSchema, type AgencyInbound } from "@/domain/agency-inbox";

const record = z.record(z.string(), z.unknown());
const objects = (value: unknown) => z.array(record).safeParse(value);
const str = (value: unknown) => (typeof value === "string" ? value : "");
const obj = (value: unknown) => record.safeParse(value).data ?? {};
export function metaInboxConfig() {
  return {
    workspace: process.env["TRINITY_INSTAGRAM_OWNER_WORKSPACE_ID"] ?? "",
    owner: process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ?? "",
    version: process.env["TRINITY_META_API_VERSION"] ?? "",
    instagram: process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"] ?? "",
    page: process.env["TRINITY_MESSENGER_PAGE_ID"] ?? "",
    whatsapp: process.env["TRINITY_WHATSAPP_PHONE_ID"] ?? "",
    enabled: process.env["TRINITY_INBOX_ENABLED"] === "true",
    autoReply: process.env["TRINITY_INBOX_AUTOREPLY_ENABLED"] === "true",
  };
}

function timestamp(raw: unknown, scale = 1) {
  const ms = Number(raw) * scale;
  return Number.isFinite(ms) && ms >= 0 && ms <= Date.now() + 60000
    ? new Date(ms).toISOString()
    : "";
}

export function normalizeMetaInbound(raw: unknown): AgencyInbound[] {
  const cfg = metaInboxConfig(),
    payload = obj(raw);
  const entries = objects(payload["entry"]).data ?? [];
  const results: AgencyInbound[] = [];
  const add = (item: unknown) => {
    const parsed = inboundSchema.safeParse(item);
    if (parsed.success && results.length < 100) results.push(parsed.data);
  };
  for (const entry of entries) {
    const account = str(entry["id"]);
    const channel =
      payload["object"] === "instagram" && account === cfg.instagram && account
        ? "instagram"
        : payload["object"] === "page" && account === cfg.page && account
          ? "messenger"
          : null;
    if (channel) {
      for (const event of objects(entry["messaging"]).data ?? []) {
        const message = obj(event["message"]),
          sender = obj(event["sender"]),
          recipient = obj(event["recipient"]);
        if (
          message["is_echo"] === true ||
          str(sender["id"]) === account ||
          str(recipient["id"]) !== account
        )
          continue;
        add({
          channel,
          externalId: message["mid"],
          senderId: sender["id"],
          accountId: account,
          text: message["text"],
          receivedAt: timestamp(event["timestamp"]),
        });
      }
    }
    for (const change of objects(entry["changes"]).data ?? []) {
      const value = obj(change["value"]);
      if (
        payload["object"] === "instagram" &&
        channel === "instagram" &&
        change["field"] === "comments"
      ) {
        const sender = obj(value["from"]);
        if (str(sender["id"]) === account) continue;
        add({
          channel: "instagram_comment",
          externalId: value["id"],
          senderId: sender["id"],
          accountId: account,
          text: value["text"],
          receivedAt: timestamp(entry["time"], 1000),
        });
      }
      if (
        payload["object"] === "whatsapp_business_account" &&
        change["field"] === "messages" &&
        cfg.whatsapp &&
        obj(value["metadata"])["phone_number_id"] === cfg.whatsapp
      ) {
        for (const message of objects(value["messages"]).data ?? []) {
          if (message["type"] !== "text") continue;
          add({
            channel: "whatsapp",
            externalId: message["id"],
            senderId: message["from"],
            accountId: cfg.whatsapp,
            text: obj(message["text"])["body"],
            receivedAt: timestamp(message["timestamp"], 1000),
          });
        }
      }
    }
  }
  return results;
}

export async function verifyMetaSignature(raw: string, signature: string | null, secret: string) {
  if (!secret || !signature || !/^sha256=[a-fA-F0-9]{64}$/.test(signature)) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.slice(7).match(/../g) ?? [], (x) => parseInt(x, 16));
  return crypto.subtle.verify("HMAC", key, bytes, enc.encode(raw));
}

export async function sendOwnedMetaReply(inbound: AgencyInbound, text: string) {
  const cfg = metaInboxConfig();
  if (!cfg.enabled || !/^v\d{1,3}\.\d{1,2}$/.test(cfg.version))
    throw new Error("Meta messaging disabled");
  const instagram = inbound.channel === "instagram" || inbound.channel === "instagram_comment";
  const account = instagram
    ? cfg.instagram
    : inbound.channel === "whatsapp"
      ? cfg.whatsapp
      : cfg.page;
  const token = instagram
    ? process.env["TRINITY_INSTAGRAM_ACCESS_TOKEN"]
    : inbound.channel === "whatsapp"
      ? process.env["TRINITY_WHATSAPP_ACCESS_TOKEN"]
      : process.env["TRINITY_MESSENGER_PAGE_TOKEN"];
  if (!account || account !== inbound.accountId || !token)
    throw new Error("Account identity or credentials unavailable");
  if (inbound.channel === "instagram_comment" && !/^\d{1,40}$/.test(inbound.externalId))
    throw new Error("Invalid comment ID");
  const endpoint =
    inbound.channel === "instagram_comment"
      ? inbound.externalId + "/replies"
      : account + "/messages";
  const host = instagram ? "graph.instagram.com" : "graph.facebook.com";
  const body =
    inbound.channel === "instagram_comment"
      ? { message: text }
      : inbound.channel === "whatsapp"
        ? {
            messaging_product: "whatsapp",
            to: inbound.senderId,
            type: "text",
            text: { body: text },
          }
        : {
            recipient: { id: inbound.senderId },
            message: { text },
            ...(inbound.channel === "messenger" ? { messaging_type: "RESPONSE" } : {}),
          };
  const res = await fetch("https://" + host + "/" + cfg.version + "/" + endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Meta reply HTTP " + res.status);
  const result = obj(await res.json());
  const messages = objects(result["messages"]).data;
  const id = str(result["message_id"]) || str(result["id"]) || str(messages?.[0]?.["id"]);
  if (!id) throw new Error("Unverified provider reply");
  return id;
}
