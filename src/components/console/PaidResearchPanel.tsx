import { readFormValue } from "./AdminSettingsFormUtils";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  dismissPaidResearchRecordFn,
  importPaidResearchRecordFn,
  listPaidResearchWorkspaceFn,
  startPaidResearchRunFn,
  syncPaidResearchRunFn,
} from "@/lib/console.functions";

const segments = [
  { value: "ecommerce", label: "E-commerce / DTC" },
  { value: "local_premium", label: "Premium local business" },
  { value: "launch_startup", label: "Launching founder" },
  { value: "agency", label: "Agency / service business" },
  { value: "saas", label: "SaaS / technology" },
] as const;

const countries = [
  { value: "us", label: "United States" },
  { value: "co", label: "Colombia" },
  { value: "mx", label: "Mexico" },
  { value: "ca", label: "Canada" },
  { value: "gb", label: "United Kingdom" },
  { value: "au", label: "Australia" },
] as const;

const fieldClass = "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm";
const buttonClass =
  "rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50";
const secondaryClass =
  "rounded-full border border-border px-3 py-2 text-xs font-semibold hover:border-primary disabled:opacity-50";

export function PaidResearchPanel() {
  const queryClient = useQueryClient();
  const [segment, setSegment] = useState<(typeof segments)[number]["value"]>("ecommerce");
  const [countryCode, setCountryCode] = useState<(typeof countries)[number]["value"]>("us");
  const [queryText, setQueryText] = useState("");
  const [city, setCity] = useState("");
  const [limit, setLimit] = useState(20);
  const [notice, setNotice] = useState("");

  const query = useQuery({
    queryKey: ["paid-research-workspace"],
    queryFn: async () => listPaidResearchWorkspaceFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: (state) =>
      state.state.data?.runs.some((run) => run.status === "queued" || run.status === "running")
        ? 15000
        : false,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["paid-research-workspace"] });
  };
  const start = useMutation({
    mutationFn: async () =>
      startPaidResearchRunFn({
        headers: await getConsoleAuthHeaders(),
        data: { segment, countryCode, query: queryText, city, limit },
      }),
    onSuccess: async (result) => {
      setNotice(result.message);
      await refresh();
    },
  });
  const sync = useMutation({
    mutationFn: async (runId: string) =>
      syncPaidResearchRunFn({
        headers: await getConsoleAuthHeaders(),
        data: { runId },
      }),
    onSuccess: async (result) => {
      setNotice(
        result.status === "succeeded"
          ? "Research completed. " +
              result.recordsIngested +
              " unique public company records are saved for review."
          : result.status === "failed"
            ? "The provider reported a failed research run."
            : "The research run is still processing at the provider.",
      );
      await refresh();
    },
  });
  const importRecord = useMutation({
    mutationFn: async (input: { recordId: string; domain: string; companyName: string }) =>
      importPaidResearchRecordFn({
        headers: await getConsoleAuthHeaders(),
        data: input,
      }),
    onSuccess: async (result) => {
      setNotice(
        result.created
          ? "Research record added to Prospects. Add a verified business contact and qualify it before any demo can be queued."
          : "A matching prospect already existed. The research record was linked to that prospect.",
      );
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: ["console-prospects"] }),
        queryClient.invalidateQueries({ queryKey: ["prospects"] }),
      ]);
    },
  });
  const dismiss = useMutation({
    mutationFn: async (recordId: string) =>
      dismissPaidResearchRecordFn({
        headers: await getConsoleAuthHeaders(),
        data: { recordId },
      }),
    onSuccess: refresh,
  });

  const busy = start.isPending || sync.isPending || importRecord.isPending || dismiss.isPending;
  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">— Autonomous acquisition · Research</p>
          <h2 className="font-display text-2xl">Paid public-market research</h2>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Search public business results through your connected Apify account, persist the
            dataset, then review each company before it enters the prospect pipeline.
          </p>
        </div>
        <span className="rounded-full border border-border px-3 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">
          Owner approval required
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs font-semibold">
          Segment
          <select
            value={segment}
            onChange={(event) => {
              const option = segments.find((item) => item.value === event.target.value);
              if (option) setSegment(option.value);
            }}
            className={fieldClass}
          >
            {segments.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">
          Country
          <select
            value={countryCode}
            onChange={(event) => {
              const option = countries.find((item) => item.value === event.target.value);
              if (option) setCountryCode(option.value);
            }}
            className={fieldClass}
          >
            {countries.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">
          City / market (optional)
          <input
            value={city}
            onChange={(event) => setCity(event.target.value)}
            maxLength={160}
            placeholder="e.g. Miami"
            className={fieldClass}
          />
        </label>
        <label className="text-xs font-semibold">
          Result target
          <select
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
            className={fieldClass}
          >
            {[10, 20, 30, 40, 50].map((value) => (
              <option key={value} value={value}>
                {value} results
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold md:col-span-2 xl:col-span-1">
          Research query
          <input
            value={queryText}
            onChange={(event) => setQueryText(event.target.value)}
            maxLength={300}
            placeholder="premium skincare DTC brands"
            className={fieldClass}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={buttonClass}
          disabled={busy || queryText.trim().length < 3}
          onClick={() => {
            if (
              window.confirm(
                "This will start a paid search through your connected Apify account and may consume provider credits. It collects public business search results only; it does not send emails, messages or outreach. Continue?",
              )
            )
              start.mutate();
          }}
        >
          {start.isPending ? "Starting research…" : "Start paid research"}
        </button>
        <button
          type="button"
          className={secondaryClass}
          onClick={() => void refresh()}
          disabled={busy || query.isPending}
        >
          Refresh workspace
        </button>
        <p className="text-[11px] text-muted-foreground">
          Requires APIFY_API_TOKEN on the server. Searches are deduplicated by exact query, segment,
          country, city and result target.
        </p>
      </div>

      {notice && (
        <p role="status" className="rounded-xl border border-border p-3 text-xs">
          {notice}
        </p>
      )}
      {start.isError && (
        <p role="alert" className="text-xs text-destructive">
          {start.error.message}
        </p>
      )}
      {sync.isError && (
        <p role="alert" className="text-xs text-destructive">
          {sync.error.message}
        </p>
      )}
      {importRecord.isError && (
        <p role="alert" className="text-xs text-destructive">
          {importRecord.error.message}
        </p>
      )}
      {dismiss.isError && (
        <p role="alert" className="text-xs text-destructive">
          {dismiss.error.message}
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Recent research runs</h3>
          <span className="text-[10px] text-muted-foreground">
            {query.data?.runs.length ?? 0} recent runs
          </span>
        </div>
        {query.isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            Loading research history…
          </p>
        )}
        {query.data?.runs.length === 0 && (
          <p className="text-xs text-muted-foreground">No paid research has been started yet.</p>
        )}
        {query.data?.runs.map((run) => {
          const starting = run.status === "queued" || String(run.runId).startsWith("pending_");
          const active = run.status === "queued" || run.status === "running";
          return (
            <div
              key={run.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold">{run.query}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {run.segment.replaceAll("_", " ")} · {run.countryCode?.toUpperCase() ?? "—"}
                  {run.city ? " · " + run.city : ""} · {run.recordsIngested ?? 0} records ·{" "}
                  {new Date(run.createdAt).toLocaleString()}
                </p>
                {run.errorCode && (
                  <p className="mt-1 text-[10px] text-destructive">{run.errorCode}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-border px-2 py-1 text-[10px] uppercase">
                  {run.status}
                </span>
                {active && (
                  <button
                    type="button"
                    className={secondaryClass}
                    disabled={busy || starting}
                    onClick={() => sync.mutate(String(run.runId))}
                  >
                    {sync.isPending && sync.variables === run.runId
                      ? "Checking…"
                      : "Check & ingest"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Public company records awaiting review</h3>
          <span className="text-[10px] text-muted-foreground">
            {query.data?.records.length ?? 0} pending review
          </span>
        </div>
        {query.data?.records.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No records awaiting review. Complete a research run to populate this list.
          </p>
        )}
        <div className="space-y-2">
          {query.data?.records.map((record) => (
            <article key={record.id} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{record.company_name}</p>
                  <p className="text-[10px] text-muted-foreground">{record.domain}</p>
                  {record.snippet && (
                    <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">
                      {record.snippet}
                    </p>
                  )}
                  <a
                    href={record.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-xs text-primary underline"
                  >
                    Review public source
                  </a>
                </div>
                <div className="flex shrink-0 flex-col gap-2">
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      importRecord.mutate({
                        recordId: record.id,
                        domain: readFormValue(form, "companyDomain"),
                        companyName: readFormValue(form, "companyName"),
                      });
                    }}
                  >
                    <label className="text-[10px] text-muted-foreground">
                      Verify company name
                      <input
                        name="companyName"
                        required
                        maxLength={200}
                        defaultValue={record.company_name}
                        className="mt-1 w-48 rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground"
                      />
                    </label>
                    <label className="text-[10px] text-muted-foreground">
                      Verify company domain
                      <input
                        name="companyDomain"
                        required
                        maxLength={255}
                        defaultValue={record.domain}
                        className="mt-1 w-48 rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground"
                      />
                    </label>
                    <button type="submit" className={buttonClass} disabled={busy}>
                      Add to prospects
                    </button>
                  </form>
                  <button
                    type="button"
                    className={secondaryClass}
                    disabled={busy}
                    onClick={() => dismiss.mutate(record.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Research results are unverified public-company evidence, not confirmed leads. No email or
        personal contact is inferred. A record must be reviewed, enriched with a published business
        contact, and manually qualified against a profitable offer before the existing
        approval-gated demo queue can accept it.
      </p>
    </section>
  );
}
