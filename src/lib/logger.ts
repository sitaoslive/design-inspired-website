// Structured JSON logger. Never logs message bodies, emails, or secrets.

export type LogLevel = "info" | "warn" | "error";

export interface LogContext {
  request_id?: string | undefined;
  job_id?: string | undefined;
  workspace_id?: string | undefined;
  route?: string | undefined;
  duration_ms?: number | undefined;
  outcome?: string | undefined;
  [key: string]: unknown;
}

const REDACTED_KEYS = new Set([
  "body",
  "email",
  "to",
  "secret",
  "token",
  "authorization",
  "api_key",
  "apikey",
  "password",
  "stripe_signature",
]);

function sanitizeContext(ctx: LogContext): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ctx)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export function logEvent(level: LogLevel, event: string, ctx: LogContext = {}): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitizeContext(ctx),
  });
  if (level === "error") {
    console.error(payload);
  } else if (level === "warn") {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

export function newRequestId(): string {
  return crypto.randomUUID();
}
