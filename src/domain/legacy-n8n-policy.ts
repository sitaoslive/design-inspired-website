// Legacy n8n provider jobs are independent of the guarded HQ cron scheduler.
export function legacyN8nSettings(input: {
  role: string | undefined;
  enabled: string | undefined;
  baseUrl: string | undefined;
  secret: string | undefined;
}) {
  if (input.role !== "hq" || input.enabled !== "true" || !input.secret || input.secret.length < 32)
    return null;
  try {
    const url = new URL(input.baseUrl ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
      return null;
    if (url.pathname !== "/") return null;
    return { origin: url.origin, secret: input.secret };
  } catch {
    return null;
  }
}
