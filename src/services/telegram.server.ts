import { logEvent } from "@/lib/logger";

export type AlertKind =
  | "prospect.replied"
  | "job.failed"
  | "webhook.error_spike"
  | "payment.received"
  | "subscription.past_due"
  | "payments.reconcile.missing";

export async function sendTelegramAlert(
  kind: AlertKind,
  message: string,
  meta: { workspaceId?: string; requestId?: string } = {},
): Promise<{ sent: boolean; reason?: string }> {
  const token = process.env["ALERT_TELEGRAM_BOT_TOKEN"];
  const chatId = process.env["ALERT_TELEGRAM_CHAT_ID"];
  if (!token || !chatId) {
    return { sent: false, reason: "telegram_not_configured" };
  }

  const text = `[Trinity Console · ${kind}]\n${message}`;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      logEvent("warn", "telegram_alert_failed", {
        status: res.status,
        workspace_id: meta.workspaceId,
        request_id: meta.requestId,
      });
      return { sent: false, reason: `http_${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    logEvent("error", "telegram_alert_error", {
      error: err instanceof Error ? err.message : "unknown",
      workspace_id: meta.workspaceId,
      request_id: meta.requestId,
    });
    return { sent: false, reason: "network_error" };
  }
}
