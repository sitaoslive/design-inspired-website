import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CircleCheck, Sparkles } from "lucide-react";
import { formatUsdFromCents } from "@/domain/pricing";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getOwnerRevenuePilotFn,
  runOwnerRevenuePilotFn,
  saveOwnerRevenuePilotFn,
} from "@/lib/owner-revenue-pilot.functions";

export function OwnerRevenuePilotPanel() {
  const qc = useQueryClient();
  const key = ["owner-revenue-pilot"];
  const [offer, setOffer] = useState<string | null>(null);
  const [batch, setBatch] = useState<number | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => getOwnerRevenuePilotFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 60000,
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["muse-business-snapshot"] }),
      qc.invalidateQueries({ queryKey: ["console-queue"] }),
    ]);
  };
  const save = useMutation({
    mutationFn: async (input: { enabled: boolean; offerCode: string; limit: number }) =>
      saveOwnerRevenuePilotFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const run = useMutation({
    mutationFn: async () => runOwnerRevenuePilotFn({ headers: await getConsoleAuthHeaders() }),
    onSettled: refresh,
  });
  const data = query.data;
  const selectedOffer = offer ?? (data?.offerCode || data?.offers[0]?.code || "");
  const limit = batch ?? data?.limit ?? 3;
  const busy = save.isPending || run.isPending;
  const recent = data?.runs[0];
  return (
    <section className="relative isolate overflow-hidden rounded-3xl border border-primary/40 bg-card p-6 md:p-9">
      <div className="pointer-events-none absolute inset-0 -z-10 trinity-glow-panel" />
      <p className="eyebrow flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Trinity / First customer</p>
      <h2 className="mt-3 font-display text-4xl leading-[.9] md:text-6xl">
        Our first mission: <span className="text-primary">earn our own revenue.</span>
      </h2>
      <p className="mt-4 max-w-3xl text-sm leading-7 text-muted-foreground">
        Pick what Trinity should sell. I will work from our recorded pipeline, catalogue and revenue target, prepare eligible opportunities and put decisions in your hands. No prospect is contacted automatically.
      </p>
      {query.isPending && <p role="status" className="mt-5 text-sm">Checking your business records…</p>}
      {query.isError && <p role="alert" className="mt-5 text-sm text-destructive">{query.error.message}</p>}
      {data && (
        <>
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            {[
              ["Recorded collected", recent?.collected],
              ["Monthly target", recent?.target],
              ["Remaining gap", recent?.gap],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-border bg-background p-5">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-2 font-display text-3xl">{typeof value === "number" ? formatUsdFromCents(value) : "Not reviewed"}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 grid gap-4 rounded-2xl border border-border bg-background p-5 md:grid-cols-[1fr_auto]">
            <label className="text-sm font-semibold">
              What should Trinity prioritize selling?
              <select value={selectedOffer} disabled={busy} onChange={(e) => setOffer(e.target.value)} className="mt-2 w-full rounded-xl border border-border bg-card p-3 text-sm">
                {!selectedOffer && <option value="">Choose an eligible offer</option>}
                {data.offerCode && !data.offers.some((item) => item.code === data.offerCode) && <option value={data.offerCode}>{data.offerCode} (not eligible)</option>}
                {data.offers.map((item) => <option key={item.code} value={item.code}>{item.name} · {formatUsdFromCents(item.price)}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Work batch
              <select value={limit} disabled={busy} onChange={(e) => setBatch(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-border bg-card p-3 text-sm">
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} opportunities / cycle</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <button type="button" disabled={busy || !data.offers.some((item) => item.code === selectedOffer)} onClick={() => save.mutate({ enabled: true, offerCode: selectedOffer, limit })} className="rounded-full bg-primary px-5 py-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">{data.enabled ? "Update pilot" : "Enable pilot"}</button>
              {data.enabled && (
                <>
                  <button type="button" disabled={busy} onClick={() => run.mutate()} className="rounded-full border border-primary px-5 py-3 text-xs font-semibold text-primary disabled:opacity-50">{run.isPending ? "Working…" : "Run now"}</button>
                  <button type="button" disabled={busy} onClick={() => save.mutate({ enabled: false, offerCode: data.offerCode, limit: data.limit })} className="rounded-full border border-border px-5 py-3 text-xs disabled:opacity-50">Pause pilot</button>
                </>
              )}
            </div>
            <p className="text-xs leading-5 text-muted-foreground md:col-span-2">
              {data.enabled ? "Pilot enabled" : "Pilot paused"} · {data.schedulerEnabled ? "Server scheduler switch enabled; external cron must be configured" : "Unattended execution disabled"} · {data.lastAt ? `Last attempt ${new Date(data.lastAt).toLocaleString()}` : "No run recorded yet"}
            </p>
          </div>
          {recent && (
            <div className="mt-5 rounded-2xl border border-border bg-background p-5">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary"><CircleCheck className="size-4" /> Recorded cycle receipt · {recent.status}</p>
              <p className="mt-3 text-sm">{recent.reviews} reviews · {recent.demos} demos queued · {recent.drafts} outreach drafts · {recent.delivery} paid-delivery preparations · {recent.failedDelivery} delivery failures</p>
              {recent.error && <p role="alert" className="mt-2 text-xs text-destructive">Cycle error: {recent.error}</p>}
              <p className="mt-2 text-xs text-muted-foreground">Offer: {recent.offer} · {new Date(recent.at).toLocaleString()}. Queued work is not a completed sale. Financial metrics are recorded net collections, not provider-reconciled balances.</p>
              <details className="mt-4 text-xs">
                <summary className="cursor-pointer font-semibold">Recent activity receipts</summary>
                {data.runs.map((r) => <p key={r.id} className="mt-2 text-muted-foreground">{new Date(r.at).toLocaleString()} · {r.offer} · {r.status} · {r.drafts} drafts · {r.demos} demos</p>)}
              </details>
            </div>
          )}
          {save.isError && <p role="alert" className="mt-3 text-sm text-destructive">{save.error.message}</p>}
          {run.isError && <p role="alert" className="mt-3 text-sm text-destructive">{run.error.message}</p>}
          {run.data && <p role="status" className="mt-3 text-sm">Cycle status: {run.data.status.replaceAll("_", " ")}.</p>}
          <div className="mt-5 flex flex-wrap gap-4 text-xs font-semibold text-primary">
            <Link to="/console/queue" className="inline-flex items-center gap-1">Decisions to review <ArrowUpRight className="size-3" /></Link>
            <Link to="/console/prospects" className="inline-flex items-center gap-1">Acquisition evidence <ArrowUpRight className="size-3" /></Link>
            <Link to="/console/pipeline" className="inline-flex items-center gap-1">Paid outcomes and delivery <ArrowUpRight className="size-3" /></Link>
          </div>
        </>
      )}
    </section>
  );
}
