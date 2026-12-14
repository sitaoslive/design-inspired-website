import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  checkApifyConnectionFn,
  listApifyResearchFn,
  queueApifyResearchFn,
} from "@/lib/apify-research.functions";
import { researchPurposeSchema, researchQuerySchema } from "@/domain/apify-research";
const templates = [
  { purpose: "market", query: "small businesses marketing challenges content creation costs" },
  {
    purpose: "product",
    query: "small business digital marketing templates customer needs reviews",
  },
  { purpose: "competition", query: "AI marketing agency website packages pricing comparison" },
  { purpose: "business", query: "premium skincare ecommerce brand product launches" },
  { purpose: "content", query: "product photography advertising creative trends small brands" },
] as const;
export function ApifyResearchPanel() {
  const qc = useQueryClient();
  const [purpose, setPurpose] = useState<
    "market" | "product" | "competition" | "business" | "content"
  >("market");
  const [queryText, setQueryText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const query = useQuery({
    queryKey: ["apify-research"],
    queryFn: async () => listApifyResearchFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 20000,
    retry: false,
  });
  const check = useMutation({
    mutationFn: async () => checkApifyConnectionFn({ headers: await getConsoleAuthHeaders() }),
  });
  const run = useMutation({
    mutationFn: async () => {
      if (!confirmed || !query.data?.ceiling) throw new Error("Confirm research budget first");
      return queueApifyResearchFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          query: researchQuerySchema.parse(queryText),
          purpose,
          limit: 10,
          approvedCents: query.data.ceiling,
          confirmed: true,
        },
      });
    },
    onSuccess: async () => {
      setConfirmed(false);
      await qc.invalidateQueries({ queryKey: ["apify-research"] });
    },
  });
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-5 space-y-4">
      <header>
        <p className="eyebrow">— Market intelligence</p>
        <h2 className="text-2xl font-semibold">Find what customers actually need.</h2>
        <p className="text-sm text-muted-foreground">
          Search public market evidence, compare offers and discover product opportunities. No
          private groups, contact harvesting or automatic outreach.
        </p>
      </header>
      <button
        type="button"
        disabled={check.isPending}
        onClick={() => check.mutate()}
        className="rounded-lg border px-3 py-2 text-sm"
      >
        Verify Apify connection (no paid run)
      </button>
      {check.data && (
        <p role="status" className="text-sm">
          {check.data.connected ? "Verified" : "Needs setup"} · {check.data.message}
        </p>
      )}
      {check.isError && <p role="alert">Connection check unavailable.</p>}
      {query.isError && (
        <p role="alert" className="text-sm text-muted-foreground">
          Bind private HQ and deploy the research ledger migration.
        </p>
      )}
      {query.data && (
        <>
          <p className="text-xs">
            {query.data.actor} · {query.data.configured ? "Token configured" : "Token missing"} ·{" "}
            {query.data.enabled ? "Paid research enabled" : "Paid research disabled"} ·{" "}
            {query.data.ceiling === null
              ? "Ceiling missing"
              : "Maximum requested charge $" + (query.data.ceiling / 100).toFixed(2)}
          </p>
          <div className="flex flex-wrap gap-2">
            {templates.map((t) => (
              <button
                type="button"
                key={t.purpose}
                className="border rounded-lg px-3 py-2 text-xs capitalize"
                onClick={() => {
                  setPurpose(t.purpose);
                  setQueryText(t.query);
                  setConfirmed(false);
                }}
              >
                {t.purpose}
              </button>
            ))}
          </div>
          <label className="block text-sm">
            Research purpose
            <select
              className="block w-full border rounded p-2 bg-background"
              value={purpose}
              onChange={(e) => {
                setPurpose(researchPurposeSchema.parse(e.target.value));
                setConfirmed(false);
              }}
            >
              {researchPurposeSchema.options.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Public search phrase
            <input
              className="block w-full border rounded p-3 bg-background"
              value={queryText}
              maxLength={240}
              onChange={(e) => {
                setQueryText(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I authorize one bounded search under the configured budget. Identical fresh or pending
            queries are reused.
          </label>
          <button
            type="button"
            className="bg-primary text-primary-foreground rounded-full px-4 py-2 disabled:opacity-50"
            disabled={
              !query.data.enabled ||
              !query.data.configured ||
              query.data.ceiling === null ||
              !confirmed ||
              !researchQuerySchema.safeParse(queryText).success ||
              run.isPending
            }
            onClick={() => run.mutate()}
          >
            Queue research
          </button>
          {run.isError && (
            <p role="alert" className="text-destructive text-sm">
              {run.error.message}
            </p>
          )}
          {query.data.jobs.map((j) => (
            <article className="border rounded-xl p-4 space-y-2" key={j.id}>
              <p className="font-semibold">{j.query}</p>
              <p className="text-xs">
                {j.status} · {j.note} ·{" "}
                {j.cost === null ? "Unsettled" : "Recorded estimate $" + (j.cost / 100).toFixed(2)}
              </p>
              {j.evidence.map((e) => (
                <div key={e.url} className="text-sm">
                  <a
                    href={e.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-primary"
                  >
                    {e.title}
                  </a>
                  <p className="text-xs text-muted-foreground">{e.snippet}</p>
                </div>
              ))}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
