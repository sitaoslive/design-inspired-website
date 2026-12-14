import { readFormValue } from "@/components/console/AdminSettingsFormUtils";
import { AcquisitionPanel } from "@/components/console/AcquisitionPanel";
import { PaidResearchPanel } from "@/components/console/PaidResearchPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Ban, Play, Plus, X } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  addProspectContactFn,
  createManualProspectFn,
  qualifyProspectFn,
  disqualifyProspectFn,
  getProspectDetailFn,
  listProspectsFn,
  queueProspectDemoNowFn,
  suppressDomainFn,
} from "@/lib/console.functions";
import type { ProspectRow } from "@/lib/console-types";

export const Route = createFileRoute("/_authenticated/console/prospects")({
  component: ProspectsPage,
});

function ProspectsPage() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [companyName, setCompanyName] = useState("");
  const [domain, setDomain] = useState("");
  const [website, setWebsite] = useState("");
  const [segment, setSegment] = useState<ProspectRow["segment"]>("ecommerce");
  const [sourceUrl, setSourceUrl] = useState("");
  const [city, setCity] = useState("");
  const [channelValue, setChannelValue] = useState("");
  const [channelSourceUrl, setChannelSourceUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["console-prospects", statusFilter, segmentFilter, cityFilter],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return listProspectsFn({
        data: { status: statusFilter, segment: segmentFilter, city: cityFilter || undefined },
        headers,
      });
    },
  });

  const detailQuery = useQuery({
    queryKey: ["console-prospect-detail", selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      if (!selectedId) return null;
      const headers = await getConsoleAuthHeaders();
      return getProspectDetailFn({ data: { prospectId: selectedId }, headers });
    },
  });

  const addMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createManualProspectFn({
        data: {
          company_name: companyName,
          domain,
          website: website || undefined,
          segment,
          source_url: sourceUrl,
          city: city || undefined,
          channel_kind: "email",
          channel_value: channelValue,
          channel_source_url: channelSourceUrl,
        },
        headers,
      });
    },
    onSuccess: async () => {
      setShowAdd(false);
      setFormError(null);
      setCompanyName("");
      setDomain("");
      setWebsite("");
      setSourceUrl("");
      setChannelValue("");
      setChannelSourceUrl("");
      await qc.invalidateQueries({ queryKey: ["console-prospects"] });
    },
    onError: (err) => setFormError(err.message),
  });

  const addContactMut = useMutation({
    mutationFn: async (input: {
      prospectId: string;
      kind: "email" | "contact_form" | "linkedin_company" | "instagram_business";
      value: string;
      sourceUrl: string;
    }) => {
      const headers = await getConsoleAuthHeaders();
      return addProspectContactFn({ data: input, headers });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["console-prospect-detail", selectedId] }),
        qc.invalidateQueries({ queryKey: ["console-prospects"] }),
      ]);
    },
  });

  const qualifyMut = useMutation({
    mutationFn: async (input: {
      prospectId: string;
      offerCode: string;
      designScore: number;
      opportunityScore: number;
      rationale: string;
    }) => {
      const headers = await getConsoleAuthHeaders();
      return qualifyProspectFn({ data: input, headers });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["console-prospect-detail", selectedId] }),
        qc.invalidateQueries({ queryKey: ["console-prospects"] }),
      ]);
    },
  });

  const queueMut = useMutation({
    mutationFn: async (prospectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return queueProspectDemoNowFn({ data: { prospectId }, headers });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["console-prospects"] });
    },
  });

  const suppressMut = useMutation({
    mutationFn: async (dom: string) => {
      const headers = await getConsoleAuthHeaders();
      return suppressDomainFn({ data: { domain: dom }, headers });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["console-prospects"] });
    },
  });

  const disqualifyMut = useMutation({
    mutationFn: async (prospectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return disqualifyProspectFn({ data: { prospectId, reason: "Manual disqualify" }, headers });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["console-prospects"] });
    },
  });

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    addMut.mutate();
  }

  const prospects = listQuery.data?.prospects ?? [];
  const scores = listQuery.data?.scores ?? {};

  return (
    <div className="space-y-6">
      <AcquisitionPanel />
      <PaidResearchPanel />
      {queueMut.isError && (
        <p role="alert" className="text-xs text-destructive">
          {queueMut.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-border bg-card px-3 py-2 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="new">New</option>
            <option value="qualified">Qualified</option>
            <option value="demo_queued">Demo queued</option>
            <option value="demo_ready">Demo ready</option>
            <option value="contacted">Contacted</option>
            <option value="replied">Replied</option>
            <option value="won">Won</option>
            <option value="do_not_contact">Do not contact</option>
          </select>
          <select
            value={segmentFilter}
            onChange={(e) => setSegmentFilter(e.target.value)}
            className="rounded-xl border border-border bg-card px-3 py-2 text-xs"
          >
            <option value="all">All segments</option>
            <option value="ecommerce">Ecommerce</option>
            <option value="local_premium">Local Premium</option>
            <option value="launch_startup">Launch Startup</option>
            <option value="agency">Agency</option>
            <option value="saas">SaaS</option>
          </select>
          <input
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            placeholder="Filter by city…"
            className="rounded-xl border border-border bg-card px-3 py-2 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
        >
          <Plus className="size-3.5" /> Add Prospect
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="grid gap-3 rounded-2xl border border-primary/50 bg-card p-5 md:grid-cols-2"
        >
          <input
            required
            placeholder="Company name"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Domain (e.g. acme.com)"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            placeholder="Website (https://...)"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <select
            value={segment}
            onChange={(e) => {
              const val = e.target.value;
              if (
                val === "ecommerce" ||
                val === "local_premium" ||
                val === "launch_startup" ||
                val === "agency" ||
                val === "saas"
              ) {
                setSegment(val);
              }
            }}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="ecommerce">Ecommerce</option>
            <option value="local_premium">Local Premium</option>
            <option value="launch_startup">Launch Startup</option>
            <option value="agency">Agency</option>
            <option value="saas">SaaS</option>
          </select>
          <input
            required
            placeholder="Prospect source URL (https://... required)"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            placeholder="City (optional)"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Published contact email"
            value={channelValue}
            onChange={(e) => setChannelValue(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Contact channel source URL (https://... required)"
            value={channelSourceUrl}
            onChange={(e) => setChannelSourceUrl(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          {formError && <p className="text-xs text-destructive md:col-span-2">{formError}</p>}
          <div className="flex gap-2 md:col-span-2">
            <button
              type="submit"
              disabled={addMut.isPending}
              className="rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
            >
              {addMut.isPending ? "Saving…" : "Save Prospect"}
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-full border border-border px-4 py-2 text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Segment</th>
              <th className="px-4 py-3">Score</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">City</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {prospects.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  No prospects match the current filters.
                </td>
              </tr>
            ) : (
              prospects.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className="cursor-pointer hover:bg-background/60"
                >
                  <td className="px-4 py-3 font-medium">
                    {p.company_name}
                    <span className="block text-xs text-muted-foreground">{p.domain}</span>
                  </td>
                  <td className="px-4 py-3">{p.segment}</td>
                  <td className="px-4 py-3">{scores[p.id] ?? "—"}/15</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs">
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{p.city ?? "—"}</td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex gap-2">
                      {p.status === "qualified" && (
                        <button
                          type="button"
                          onClick={() => queueMut.mutate(p.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-primary px-2.5 py-1 text-[11px] text-primary"
                        >
                          <Play className="size-3" /> Demo
                        </button>
                      )}
                      {(p.status === "new" || p.status === "qualified") && (
                        <button
                          type="button"
                          onClick={() => disqualifyMut.mutate(p.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary"
                        >
                          Disqualify
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => suppressMut.mutate(p.domain)}
                        className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-destructive hover:text-destructive"
                      >
                        <Ban className="size-3" /> Suppress
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedId && detailQuery.data?.prospect && (
        <div className="rounded-2xl border border-primary/50 bg-card p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl">
              {String(detailQuery.data.prospect.company_name)}
            </h3>
            <button type="button" onClick={() => setSelectedId(null)}>
              <X className="size-5" />
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Source: {String(detailQuery.data.prospect.source_url)}
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div>
                <p className="eyebrow">— Verified Contact Channels</p>
                <ul className="mt-2 space-y-2 text-sm">
                  {detailQuery.data.channels.map((ch) => (
                    <li key={String(ch.id)} className="rounded-lg border border-border p-2">
                      <p>
                        {String(ch.kind)}: <strong>{String(ch.value)}</strong>
                      </p>
                      <a
                        href={String(ch.source_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] text-primary underline"
                      >
                        Evidence source
                      </a>
                    </li>
                  ))}
                </ul>
                {detailQuery.data.channels.length === 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    No contact channel has been verified yet.
                  </p>
                )}
              </div>
              {detailQuery.data.prospect.status !== "do_not_contact" && (
                <form
                  className="space-y-2 rounded-xl border border-border p-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const kind = readFormValue(form, "kind");
                    if (
                      kind !== "email" &&
                      kind !== "contact_form" &&
                      kind !== "linkedin_company" &&
                      kind !== "instagram_business"
                    )
                      return;
                    addContactMut.mutate({
                      prospectId: String(detailQuery.data.prospect.id),
                      kind,
                      value: readFormValue(form, "value"),
                      sourceUrl: readFormValue(form, "sourceUrl"),
                    });
                  }}
                >
                  <p className="text-xs font-semibold">Add a published business contact</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      name="kind"
                      className="rounded-lg border border-border bg-background px-2 py-2 text-xs"
                    >
                      <option value="email">Business email</option>
                      <option value="contact_form">Contact form</option>
                      <option value="linkedin_company">Company LinkedIn</option>
                      <option value="instagram_business">Business Instagram</option>
                    </select>
                    <input
                      name="value"
                      required
                      maxLength={500}
                      placeholder="Public email, URL or handle"
                      className="rounded-lg border border-border bg-background px-2 py-2 text-xs"
                    />
                  </div>
                  <input
                    name="sourceUrl"
                    type="url"
                    required
                    placeholder="HTTPS page where this contact is published"
                    className="w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={addContactMut.isPending}
                    className="rounded-full border border-primary px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"
                  >
                    {addContactMut.isPending ? "Saving…" : "Save verified contact"}
                  </button>
                  {addContactMut.isError && (
                    <p role="alert" className="text-xs text-destructive">
                      {addContactMut.error.message}
                    </p>
                  )}
                  {addContactMut.isSuccess && (
                    <p role="status" className="text-xs text-primary">
                      Contact evidence saved.
                    </p>
                  )}
                </form>
              )}
            </div>
            <div className="space-y-3">
              <div>
                <p className="eyebrow">— Owner qualification</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {detailQuery.data.score
                    ? `Current score: ${detailQuery.data.score.design_score + detailQuery.data.score.opportunity_score + detailQuery.data.score.fit_score}/15 · ${String(detailQuery.data.prospect.status)}`
                    : "Not yet qualified. Score the opportunity and confirm a profitable offer."}
                </p>
              </div>
              {detailQuery.data.prospect.status !== "do_not_contact" &&
                detailQuery.data.prospect.status !== "disqualified" && (
                  <form
                    className="space-y-2 rounded-xl border border-border p-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      qualifyMut.mutate({
                        prospectId: String(detailQuery.data.prospect.id),
                        offerCode: readFormValue(form, "offerCode"),
                        designScore: Number(form.get("designScore")),
                        opportunityScore: Number(form.get("opportunityScore")),
                        rationale: readFormValue(form, "rationale"),
                      });
                    }}
                  >
                    <label className="block text-xs font-semibold">
                      Profitable offer
                      <select
                        name="offerCode"
                        required
                        className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                      >
                        {detailQuery.data.offers
                          .filter((offer) => offer.profitable)
                          .map((offer) => (
                            <option key={offer.code} value={offer.code}>
                              {offer.name} · ${(offer.priceUsdCents / 100).toFixed(0)}
                            </option>
                          ))}
                      </select>
                    </label>
                    {detailQuery.data.offers.filter((offer) => offer.profitable).length === 0 && (
                      <p className="text-xs text-destructive">
                        No active profitable offer matches this segment. Update the offer catalogue
                        first.
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-xs font-semibold">
                        Design / brand opportunity
                        <select
                          name="designScore"
                          defaultValue="3"
                          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          {[1, 2, 3, 4, 5].map((value) => (
                            <option key={value} value={value}>
                              {value}/5
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-semibold">
                        Commercial opportunity
                        <select
                          name="opportunityScore"
                          defaultValue="3"
                          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          {[1, 2, 3, 4, 5].map((value) => (
                            <option key={value} value={value}>
                              {value}/5
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <textarea
                      name="rationale"
                      required
                      minLength={10}
                      maxLength={2000}
                      rows={3}
                      placeholder="Explain the public evidence, fit, visible opportunity and why this offer makes commercial sense."
                      className="w-full rounded-lg border border-border bg-background p-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={
                        qualifyMut.isPending ||
                        detailQuery.data.offers.every((offer) => !offer.profitable) ||
                        !detailQuery.data.channels.some((channel) => channel.kind === "email")
                      }
                      className="rounded-full bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
                    >
                      {qualifyMut.isPending ? "Scoring…" : "Save owner qualification"}
                    </button>
                    {!detailQuery.data.channels.some((channel) => channel.kind === "email") && (
                      <p className="text-[10px] text-muted-foreground">
                        Add a published business email with its evidence source before
                        qualification.
                      </p>
                    )}
                    {qualifyMut.isError && (
                      <p role="alert" className="text-xs text-destructive">
                        {qualifyMut.error.message}
                      </p>
                    )}
                    {qualifyMut.isSuccess && (
                      <p role="status" className="text-xs text-primary">
                        Score saved: {qualifyMut.data.total}/15 · {qualifyMut.data.status}
                      </p>
                    )}
                  </form>
                )}
              <div>
                <p className="eyebrow">— Events Timeline</p>
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {detailQuery.data.events.map((ev) => (
                    <li key={String(ev.id)}>
                      [{String(ev.created_at).slice(0, 16)}] {String(ev.type)} by {String(ev.actor)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
