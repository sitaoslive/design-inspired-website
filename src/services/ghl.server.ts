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
const BUSINESS = "Trinity AI Studio · Trinity AD";
export function buildLegalFooter(unsubscribeUrl?: string) {
  const address =
    process.env["TRINITY_PHYSICAL_ADDRESS"]?.trim() ||
    "Physical business address required (configure TRINITY_PHYSICAL_ADDRESS)";
  const url = unsubscribeUrl || process.env["TRINITY_UNSUBSCRIBE_URL"] || "{{unsubscribe_link}}";
  return "\n\n---\n" + BUSINESS + "\n" + address + "\nUnsubscribe: " + url;
}
export function appendLegalFooter(bodyText: string, unsubscribeUrl?: string) {
  return bodyText.trimEnd() + buildLegalFooter(unsubscribeUrl);
}
export function requireOutreachConfiguration(workspaceId?: string) {
  const address = process.env["TRINITY_PHYSICAL_ADDRESS"]?.trim() ?? "";
  const raw = process.env["TRINITY_UNSUBSCRIBE_URL"]?.trim() ?? "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Configure a working HTTPS unsubscribe page before sending.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    /localhost|\.example$|\.invalid$/.test(url.hostname) ||
    raw.includes("{") ||
    process.env["TRINITY_UNSUBSCRIBE_VERIFIED"] !== "true"
  )
    throw new Error("Verify the unsubscribe mechanism before sending.");
  if (address.length < 10 || /required|placeholder|configure|\{\{/i.test(address))
    throw new Error("Configure the actual physical business address before sending.");
  if (!process.env["GHL_API_KEY"] || !process.env["GHL_LOCATION_ID"])
    throw new Error("GoHighLevel is not configured.");
  if (
    !process.env["TRINITY_GHL_WORKSPACE_ID"] ||
    (workspaceId && workspaceId !== process.env["TRINITY_GHL_WORKSPACE_ID"])
  )
    throw new Error("GoHighLevel must be assigned to this workspace.");
  return { footer: buildLegalFooter(raw), url: raw };
}
export function prepareOutreachBody(body: string, workspaceId: string) {
  const { footer } = requireOutreachConfiguration(workspaceId);
  return body.trimEnd() + footer;
}
export async function sendEmailViaGhl(input: GhlSendInput): Promise<GhlSendResult> {
  if (input.messageStatus !== "sending") throw new Error("ghl_refused_message_not_sending");
  const { footer } = requireOutreachConfiguration();
  if (!input.bodyText.endsWith(footer)) throw new Error("ghl_refused_unapproved_footer");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.to) || /[\r\n]/.test(input.subject))
    throw new Error("ghl_invalid_recipient_or_subject");
  const endpoint = "https://services.leadconnectorhq.com/conversations/messages";
  // One submission only. A timeout or ambiguous response must be reconciled.
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env["GHL_API_KEY"],
      Version: "2021-04-15",
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      type: "Email",
      locationId: process.env["GHL_LOCATION_ID"],
      emailTo: input.to,
      subject: input.subject,
      message: input.bodyText,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("ghl_http_" + response.status);
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("messageId" in data) ||
    typeof data.messageId !== "string" ||
    !data.messageId.trim()
  )
    throw new Error("ghl_provider_id_missing");
  return { ghlMessageId: data.messageId };
}
