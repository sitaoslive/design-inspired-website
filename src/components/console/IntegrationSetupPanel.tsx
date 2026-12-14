import { useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getIntegrationSetupFn } from "@/lib/console.functions";
const descriptions: Record<string, { name: string; purpose: string; next: string }> = {
  neokens: {
    name: "Neokens",
    purpose: "AI model routing and intelligence",
    next: "Set the server key, then use the existing model discovery and connection test controls below.",
  },
  stripe: {
    name: "Stripe",
    purpose: "Payments and subscriptions",
    next: "Set server credentials and register the /api/v1/webhooks/stripe endpoint. Configure approved price IDs before selling.",
  },
  ghl: {
    name: "GoHighLevel",
    purpose: "CRM and approved outreach",
    next: "Set the API key, location and webhook secret. Verify sender permissions before enabling outreach.",
  },
  n8n: {
    name: "n8n",
    purpose: "Durable automation handoffs",
    next: "Import the repository workflow definitions and configure the matching server URL and signing secret.",
  },
  apify: {
    name: "Apify",
    purpose: "Business and prospect research",
    next: "Set the token and verify the intended actor and dataset before running research.",
  },
  fal_ai: {
    name: "fal.ai",
    purpose: "Image render jobs",
    next: "Set the server key and verify the configured model and result format.",
  },
  ltx_studio: {
    name: "LTX Studio",
    purpose: "Cinema render jobs",
    next: "Set LTX_STUDIO_API_KEY and LTX_STUDIO_ENDPOINT to https://api.ltx.io/v2/text-to-video. Submit an approved render and verify the saved result.",
  },
  elevenlabs: {
    name: "ElevenLabs",
    purpose: "Voiceover and narration generation",
    next: "Set ELEVENLABS_API_KEY and an approved ELEVENLABS_VOICE_ID in server secrets. The speech adapter is ready; the Sound Lab delivery and credit workflow still requires activation.",
  },
  gmail: {
    name: "Gmail",
    purpose: "Mailbox and draft assistance",
    next: "Configure an authorized mailbox token. The current adapter requires token renewal outside Trinity.",
  },
  framer: {
    name: "Framer",
    purpose: "Website handoff",
    next: "Configure the receiving webhook. This adapter is a handoff, not proof of website deployment.",
  },
  telegram: {
    name: "Telegram",
    purpose: "Owner alerts",
    next: "Configure the bot token and destination chat.",
  },
};
export function IntegrationSetupPanel() {
  const query = useQuery({
    queryKey: ["integration-setup"],
    queryFn: async () => getIntegrationSetupFn({ headers: await getConsoleAuthHeaders() }),
  });
  const integrations = query.data ?? [];
  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Integration setup</p>
          <h3 className="font-display text-2xl">Connect your tools in one place</h3>
        </div>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          className="rounded-full border border-border px-4 py-2 text-xs"
        >
          Refresh configuration
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        Configure credentials in the server environment or hosting secrets manager. This checklist
        never reveals secret values or makes live provider requests. Configuration is not proof of
        connectivity.
      </p>
      {query.isPending && <p role="status">Checking configuration…</p>}
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          {query.error.message}
        </p>
      )}
      {query.data && (
        <>
          <p className="text-sm">
            {integrations.filter((i) => i.configured).length} of {integrations.length} providers
            have required environment settings.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {integrations.map((i) => {
              const d = descriptions[i.provider];
              return (
                <article
                  key={i.provider}
                  className="rounded-xl border border-border bg-background p-4 space-y-2"
                >
                  <div className="flex justify-between gap-2">
                    <h4 className="font-semibold">{d?.name ?? i.provider}</h4>
                    <span className="text-xs text-muted-foreground">
                      {i.configured ? "Configured · unverified" : "Setup required"}
                    </span>
                  </div>
                  <p className="text-xs">{d?.purpose}</p>
                  {i.missingEnv.length > 0 && (
                    <p className="font-mono text-xs break-all">
                      Missing or invalid: {i.missingEnv.join(", ")}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{d?.next}</p>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
