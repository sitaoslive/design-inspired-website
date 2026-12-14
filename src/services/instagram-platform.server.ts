import {
  advanceInstagramState,
  nextInstagramCommand,
  readInstagramMetric,
  type InstagramPlan,
  type InstagramState,
  type InstagramObservation,
} from "@/domain/instagram-publication";

export function instagramConfiguration() {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ?? "";
  const workspace = process.env["TRINITY_INSTAGRAM_OWNER_WORKSPACE_ID"] ?? "";
  const account = process.env["TRINITY_INSTAGRAM_ACCOUNT_ID"] ?? "";
  const token = process.env["TRINITY_INSTAGRAM_ACCESS_TOKEN"] ?? "";
  const version = process.env["TRINITY_INSTAGRAM_API_VERSION"] ?? "";
  const hosts = (process.env["TRINITY_INSTAGRAM_MEDIA_HOSTS"] ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const configured = Boolean(
    owner &&
    workspace &&
    /^\d{1,40}$/.test(account) &&
    token &&
    /^v\d{1,3}\.\d{1,2}$/.test(version) &&
    hosts.length,
  );
  return {
    owner,
    workspace,
    account,
    token,
    version,
    hosts,
    configured,
    enabled: configured && process.env["TRINITY_INSTAGRAM_PUBLISH_ENABLED"] === "true",
  };
}

async function graph(path: string, body?: Record<string, string>, query?: Record<string, string>) {
  const cfg = instagramConfiguration();
  if (!cfg.configured) throw new Error("Instagram configuration required");
  if (!/^\d{1,40}(?:\/(?:media|media_publish|insights|content_publishing_limit))?$/.test(path))
    throw new Error("Invalid Meta endpoint");
  const url = new URL("https://graph.instagram.com/" + cfg.version + "/" + path);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + cfg.token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Meta request returned HTTP " + response.status);
  const raw: unknown = await response.json();
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || "error" in raw)
    throw new Error("Invalid Meta response");
  return Object.fromEntries(Object.entries(raw));
}

export async function executeInstagramCommand(plan: InstagramPlan, state: InstagramState) {
  const cfg = instagramConfiguration();
  if (!cfg.enabled || plan.accountId !== cfg.account)
    throw new Error("Instagram publishing disabled or account changed");
  const cmd = nextInstagramCommand(plan, state);
  const raw =
    cmd.kind === "create"
      ? await graph(cfg.account + "/media", cmd.body)
      : cmd.kind === "poll"
        ? await graph(cmd.containerId, undefined, { fields: "status_code" })
        : await graph(cfg.account + "/media_publish", { creation_id: cmd.containerId });
  const result = {
    ...(typeof raw["id"] === "string" ? { id: raw["id"] } : {}),
    ...(typeof raw["status_code"] === "string" ? { status: raw["status_code"] } : {}),
  };
  return advanceInstagramState(plan, state, cmd, result, new Date().toISOString());
}

export async function captureInstagramObservation(
  state: InstagramState,
  windowHours: 24 | 72 | 168,
): Promise<InstagramObservation> {
  const cfg = instagramConfiguration();
  if (!cfg.configured || !state.mediaId || !state.publishedAt)
    throw new Error("Published media unavailable");
  const get = async (metric: string) => {
    try {
      return readInstagramMetric(await graph(state.mediaId! + "/insights", undefined, { metric }));
    } catch {
      // Unsupported metrics and permission failures are unknown, never zero.
      return null;
    }
  };
  const [reach, shares, saved, views] = await Promise.all([
    get("reach"),
    get("shares"),
    get("saved"),
    get("views"),
  ]);
  const now = new Date();
  return {
    windowHours,
    capturedAt: now.toISOString(),
    actualAgeHours: (now.getTime() - Date.parse(state.publishedAt)) / 3600000,
    reach,
    shares,
    saved,
    views,
  };
}
