import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function resolveSupabaseConnectOrigins(): string[] {
  const raw = process.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"] || "";
  if (!raw) return [];
  try {
    const parsed = new URL(raw);
    return [parsed.origin, `wss://${parsed.host}`];
  } catch {
    return [];
  }
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "DENY");
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "same-origin");
  if (!headers.has("Strict-Transport-Security")) {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (!headers.has("Content-Security-Policy")) {
    const extraConnect = resolveSupabaseConnectOrigins().join(" ");
    const connectSrc = ["'self'", "https://*.supabase.co", "wss://*.supabase.co", extraConnect]
      .filter(Boolean)
      .join(" ");
    headers.set(
      "Content-Security-Policy",
      `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; media-src 'self' https:; connect-src ${connectSrc}; frame-ancestors 'none';`,
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if (new URL(request.url).pathname === "/api/v1/webhooks/trinity-ad") {
        const { handleWebsiteBridge } = await import("./services/website-bridge.server");
        return withSecurityHeaders(await handleWebsiteBridge(request));
      }
      if (new URL(request.url).pathname === "/api/v1/webhooks/meta") {
        const { handleMetaWebhook } = await import("./services/meta-channel.server");
        return withSecurityHeaders(await handleMetaWebhook(request));
      }
      if (
        ["/api/v1/internal/nexus-worker", "/api/v1/internal/deployment-readiness"].includes(
          new URL(request.url).pathname,
        )
      ) {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        const { authenticateCronRequest } = await import("./integrations/supabase/cron-auth");
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return withSecurityHeaders(unauthorized);
        const { checkDeploymentReadiness } = await import("./services/deployment-readiness.server");
        const readiness = await checkDeploymentReadiness();
        if (
          !readiness.ready ||
          new URL(request.url).pathname === "/api/v1/internal/deployment-readiness"
        )
          return withSecurityHeaders(
            Response.json(readiness, {
              status: readiness.ready ? 200 : 503,
              headers: { "Cache-Control": "no-store" },
            }),
          );
        const { hqWorkerEnabled, workerTickCompleted } =
          await import("./domain/deployment-readiness");
        if (
          !hqWorkerEnabled(
            process.env["TRINITY_DEPLOYMENT_ROLE"],
            process.env["TRINITY_NEXUS_WORKER_ENABLED"],
          )
        ) {
          return withSecurityHeaders(
            Response.json(
              { ready: true, workerEnabled: false, reason: "worker_activation_required" },
              { status: 503, headers: { "Cache-Control": "no-store" } },
            ),
          );
        }
        const started = new Date().toISOString();
        // A failure in one subsystem must not starve the other queues.
        const tasks = await Promise.allSettled([
          import("./services/nexus-worker.server").then((m) => m.runNexusWorkerTick()),
          import("./services/content-sprint-worker.server").then((m) => m.runContentSprintTick()),
          import("./services/social-worker.server").then((m) => m.runSocialWorkerTick()),
          import("./services/instagram-insights.server").then((m) => m.runInstagramInsightsTick()),
          import("./services/channel-sales-worker.server").then((m) => m.runChannelSalesTick()),
          import("./services/content-autopilot.server").then((m) => m.runContentAutopilotTick()),
        ]);
        const outcomes = Object.fromEntries(
          [
            "nexus",
            "contentSprint",
            "social",
            "instagramInsights",
            "channelSales",
            "contentAutopilot",
          ].map((name, index) => {
            const result = tasks[index];
            return [
              name,
              result?.status === "fulfilled"
                ? { ok: workerTickCompleted(result), result: result.value }
                : { ok: false, error: "worker_requires_attention" },
            ];
          }),
        );
        const { recordWorkerHealth } = await import("./services/operational-health.server");
        const heartbeatRecorded = await recordWorkerHealth(started, tasks).catch(() => false);
        return withSecurityHeaders(
          Response.json(
            { ...outcomes, heartbeatRecorded },
            {
              status: heartbeatRecorded && tasks.every(workerTickCompleted) ? 200 : 503,
              headers: { "Cache-Control": "no-store" },
            },
          ),
        );
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return withSecurityHeaders(normalized);
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
