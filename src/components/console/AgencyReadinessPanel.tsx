import { useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { readAgencyReadinessFn } from "@/lib/agency-readiness.functions";

export function AgencyReadinessPanel() {
  const query = useQuery({
    queryKey: ["agency-readiness"],
    queryFn: async () => readAgencyReadinessFn({ headers: await getConsoleAuthHeaders() }),
    retry: false,
  });
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-5 space-y-3">
      <header>
        <p className="eyebrow">— Launch control</p>
        <h2 className="text-2xl font-semibold">Connection readiness</h2>
        <p className="text-sm text-muted-foreground">
          Configuration and schema checks only. No paid generation, charges or messages are
          triggered.
        </p>
      </header>
      <button
        type="button"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
        className="rounded-full border border-border px-3 py-2 text-xs"
      >
        Recheck setup
      </button>
      {query.isError && (
        <p role="alert" className="text-sm text-muted-foreground">
          Readiness unavailable. Confirm platform-owner access and database connection.
        </p>
      )}
      {query.data && (
        <>
          <p className="text-sm">
            {query.data.checks.filter((c) => c.ready).length} of {query.data.checks.length}{" "}
            configuration checks passed. Live provider tests remain separate.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {query.data.checks.map((c) => (
              <article key={c.name} className="rounded-lg border border-border bg-background p-3">
                <p className="font-semibold text-sm">{c.name}</p>
                <p className="text-xs text-primary">
                  {c.ready ? "Configured · verify live" : "Needs setup"}
                </p>
                {!c.ready && <p className="text-xs text-muted-foreground mt-1">{c.action}</p>}
              </article>
            ))}
          </div>
          <p className="text-xs">
            Express checkout mode: {query.data.liveCheckout ? "Live configured" : "Test"} ·
            Concierge automatic replies:{" "}
            {query.data.autoReply ? "Enabled for supported intents" : "Disabled"}
          </p>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        TikTok direct publishing remains unavailable pending an eligible approved integration. Never
        bypass platform permissions.
      </p>
    </section>
  );
}
