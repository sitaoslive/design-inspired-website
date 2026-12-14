import { Link2, ShieldCheck } from "lucide-react";
import {
  BUSINESS_CONNECTORS,
  type BusinessConnectorKey,
  type CustomerBusinessConnection,
} from "@/domain/customer-business";
import type { ReactNode } from "react";

interface BusinessSettingsPanelProps {
  connections: CustomerBusinessConnection[];
  onRequestConnection: (providerKey: BusinessConnectorKey) => void;
  legacySettings: ReactNode;
}

export function BusinessSettingsPanel(props: BusinessSettingsPanelProps) {
  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-card p-6 md:p-8">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Link2 className="size-5" />
          </div>
          <div>
            <p className="eyebrow">— Your connected business</p>
            <h1 className="mt-1 font-display text-4xl md:text-5xl">Bring your systems together.</h1>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          Connect the tools your business already uses. A connection is only shown as live after its
          credentials and account access have been verified.
        </p>
        <div className="mt-7 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {BUSINESS_CONNECTORS.map((connector) => {
            const connection = props.connections.find((item) => item.providerKey === connector.key);
            const status = connection?.status ?? "revoked";
            const connected = status === "connected";
            const requested = status === "requested";
            return (
              <article
                key={connector.key}
                className="rounded-2xl border border-border bg-background p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{connector.name}</p>
                    <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">
                      {connector.category}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest ${connected ? "border-primary/40 text-primary" : "border-border text-muted-foreground"}`}
                  >
                    {connected
                      ? "Connected"
                      : requested
                        ? "Requested"
                        : status === "degraded"
                          ? "Needs attention"
                          : status === "failed"
                            ? "Failed"
                            : "Not connected"}
                  </span>
                </div>
                <p className="mt-3 min-h-10 text-xs leading-5 text-muted-foreground">
                  {connector.description}
                </p>
                {!connected && (
                  <button
                    type="button"
                    onClick={() => props.onRequestConnection(connector.key)}
                    disabled={requested}
                    className="mt-4 inline-flex items-center gap-2 rounded-full border border-primary/50 px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-primary hover:bg-primary/10 disabled:opacity-50"
                  >
                    <Link2 className="size-3.5" />
                    {requested ? "Request sent" : "Request connection"}
                  </button>
                )}
                {connection?.lastError && (
                  <p className="mt-3 text-xs text-destructive">{connection.lastError}</p>
                )}
              </article>
            );
          })}
        </div>
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="text-xs leading-5 text-muted-foreground">
            Connection requests are recorded for provisioning. OAuth consent screens, credential
            vaulting and live provider-specific execution handlers must be enabled for each
            integration before it can access or change business data. No credentials are collected
            in this screen.
          </p>
        </div>
      </section>
      <details className="rounded-3xl border border-border bg-card p-5">
        <summary className="cursor-pointer text-sm font-semibold">
          Account, billing, brand and project settings
        </summary>
        <div className="mt-6 border-t border-border pt-6">{props.legacySettings}</div>
      </details>
    </div>
  );
}
