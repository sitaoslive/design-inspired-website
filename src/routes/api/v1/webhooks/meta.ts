import { createFileRoute } from "@tanstack/react-router";
import { readBoundedRequestText } from "@/lib/http.server";
import { verifyMetaSignature } from "@/services/meta-inbox.server";
import { ingestMetaInbound } from "@/lib/agency-inbox.server";
import { getConsoleAdminClient } from "@/services/supabase-console.server";

export const Route = createFileRoute("/api/v1/webhooks/meta")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const q = new URL(request.url).searchParams;
        const token = process.env["TRINITY_META_WEBHOOK_VERIFY_TOKEN"];
        return token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token
          ? new Response(q.get("hub.challenge") ?? "", { status: 200 })
          : new Response("Forbidden", { status: 403 });
      },
      POST: async ({ request }: { request: Request }) => {
        const raw = await readBoundedRequestText(request, 262144);
        if (raw === null) return new Response("Too large", { status: 413 });
        if (
          !(await verifyMetaSignature(
            raw,
            request.headers.get("x-hub-signature-256"),
            process.env["TRINITY_META_APP_SECRET"] ?? "",
          ))
        )
          return new Response("Forbidden", { status: 403 });
        try {
          await ingestMetaInbound(getConsoleAdminClient(), JSON.parse(raw));
          return Response.json({ ok: true });
        } catch {
          return new Response("Inbox unavailable", { status: 503 });
        }
      },
    },
  },
});
