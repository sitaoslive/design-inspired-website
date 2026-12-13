import { logEvent } from "@/lib/logger";

export interface GhlSendInput {
  messageStatus: string;
  to: string;
  subject: string;
  bodyText: string;
  idempotencyKey: string;
  unsubscribeUrl?: string;
}

export interface GhlSendResult {
  ghlMessageId: string;
}

const DEFAULT_BUSINESS_NAME = "Trinity AI Studio · Trinity AD";

export function buildLegalFooter(unsubscribeUrl?: string): string {
  const address =
    process.env["TRINITY_PHYSICAL_ADDRESS"] ||
    "Physical business address required (configure TRINITY_PHYSICAL_ADDRESS)";
  const unsub = unsubscribeUrl || "{{unsubscribe_link}}";
  return `\n\n---\n${DEFAULT_BUSINESS_NAME}\n${address}\nUnsubscribe: ${unsub}`;
}

export function appendLegalFooter(bodyText: string, unsubscribeUrl?: string): string {
  const trimmed = bodyText.trimEnd();
  if (trimmed.includes(DEFAULT_BUSINESS_NAME) && trimmed.includes("Unsubscribe:")) {
    return trimmed;
  }
  return `${trimmed}${buildLegalFooter(unsubscribeUrl)}`;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Sends an approved email via GoHighLevel API v2.
 * Guardrail: refuses to run unless the message row is already in `sending` state.
 * Retries up to 3 times on 5xx/network errors with the same idempotencyKey; never retries 4xx.
 */
export async function sendEmailViaGhl(input: GhlSendInput): Promise<GhlSendResult> {
  if (input.messageStatus !== "sending") {
    throw new Error("ghl_refused_message_not_sending");
  }

  const apiKey = process.env["GHL_API_KEY"];
  const locationId = process.env["GHL_LOCATION_ID"];
  if (!apiKey || !locationId) {
    throw new Error("Missing GHL_API_KEY or GHL_LOCATION_ID");
  }

  const fullText = appendLegalFooter(input.bodyText);
  const endpoint =
    process.env["GHL_MESSAGES_ENDPOINT"] ||
    "https://services.leadconnectorhq.com/conversations/messages";

  const maxAttempts = 3;
  let lastError = "unknown_ghl_error";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Version: "2021-04-15",
          "Content-Type": "application/json",
          "Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify({
          type: "Email",
          locationId,
          emailTo: input.to,
          subject: input.subject,
          message: fullText,
        }),
      });

      if (res.ok) {
        const json: unknown = await res.json();
        const messageId =
          typeof json === "object" &&
          json !== null &&
          "messageId" in json &&
          typeof json.messageId === "string"
            ? json.messageId
            : input.idempotencyKey;
        return { ghlMessageId: messageId };
      }

      const errText = await res.text();
      lastError = `ghl_http_${res.status}: ${errText.slice(0, 300)}`;
      logEvent("warn", "ghl_send_non_2xx", {
        status: res.status,
        attempt,
        outcome: res.status >= 400 && res.status < 500 ? "no_retry_4xx" : "will_retry",
      });

      // Never retry 4xx client errors.
      if (res.status >= 400 && res.status < 500) {
        throw new Error(lastError);
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : "ghl_network_error";
      if (lastError.startsWith("ghl_http_4")) {
        throw err;
      }
    }

    if (attempt < maxAttempts) {
      await sleep(attempt * 500);
    }
  }

  throw new Error(lastError);
}
