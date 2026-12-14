import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getCustomerIntelligenceProfileFn,
  resetCustomerIntelligenceProfileFn,
  saveCustomerIntelligenceProfileFn,
} from "@/lib/customer-intelligence.functions";
import type {
  CustomerIntelligenceProfile,
  CustomerIntelligenceProfileResult,
} from "@/lib/customer-intelligence.server";

const fields: Array<{ key: keyof CustomerIntelligenceProfile; title: string; hint: string }> = [
  {
    key: "business",
    title: "Business DNA",
    hint: "Industry, niche, location, business model and strategic objectives.",
  },
  {
    key: "brand",
    title: "Brand DNA",
    hint: "Positioning, personality, typography, archetype and identity principles.",
  },
  {
    key: "audience",
    title: "Audience DNA",
    hint: "Customer personas, needs, motivations, buying triggers and objections.",
  },
  {
    key: "product",
    title: "Product DNA",
    hint: "Products, services, features, differentiators and constraints.",
  },
  {
    key: "creative",
    title: "Creative DNA",
    hint: "Visual styles, lighting, composition, pacing, storytelling and references.",
  },
  {
    key: "marketing",
    title: "Marketing DNA",
    hint: "Channels, campaign objectives, offers, messaging and seasonal priorities.",
  },
  {
    key: "performance",
    title: "Performance DNA",
    hint: "Verified campaign results, winning formats, weak performers and KPIs.",
  },
  {
    key: "commercial",
    title: "Commercial DNA",
    hint: "Budget ranges, revenue objectives, margin priorities and sales constraints.",
  },
  {
    key: "experience",
    title: "Customer Experience DNA",
    hint: "Communication, approvals, revisions and delivery expectations.",
  },
];
const blank: CustomerIntelligenceProfile = {
  business: "",
  brand: "",
  audience: "",
  product: "",
  creative: "",
  marketing: "",
  performance: "",
  commercial: "",
  experience: "",
};
const fieldClass = "mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm";

export function CustomerIntelligencePanel({
  brandId,
  brandName,
}: {
  brandId?: string;
  brandName: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["customer-intelligence", brandId ?? "primary"];
  const query = useQuery<CustomerIntelligenceProfileResult>({
    queryKey,
    queryFn: async () =>
      getCustomerIntelligenceProfileFn({
        headers: await getConsoleAuthHeaders(),
        data: brandId ? { brandId } : {},
      }),
  });
  const [profile, setProfile] = useState<CustomerIntelligenceProfile>(blank);
  useEffect(() => {
    if (query.data) setProfile(query.data.confirmedProfile);
  }, [query.data]);

  const refresh = async () => queryClient.invalidateQueries({ queryKey });
  const save = useMutation({
    mutationFn: async () =>
      saveCustomerIntelligenceProfileFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          ...(brandId ? { brandId } : {}),
          expectedRevision: query.data?.revision ?? 0,
          profile,
        },
      }),
    onSuccess: refresh,
  });
  const reset = useMutation({
    mutationFn: async () =>
      resetCustomerIntelligenceProfileFn({
        headers: await getConsoleAuthHeaders(),
        data: { ...(brandId ? { brandId } : {}), expectedRevision: query.data?.revision ?? 0 },
      }),
    onSuccess: async () => {
      setProfile(blank);
      await refresh();
    },
  });
  const observed = query.data?.observedTaste;
  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">— Trinity DNA 4.0</p>
          <h3 className="font-display text-2xl">{brandName} intelligence profile</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Nine connected layers. Customer-confirmed facts remain separate from AI-inferred and
            activity-derived observations. These notes inform creative studios but never override
            project instructions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (
              window.confirm(
                "Reset this DNA profile? This clears its confirmed and inferred notes, but retains Brand DNA, projects, assets and the audit history.",
              )
            )
              reset.mutate();
          }}
          disabled={query.isPending || save.isPending || reset.isPending}
          className="rounded-full border border-border px-3 py-2 text-xs text-muted-foreground hover:border-destructive hover:text-destructive disabled:opacity-50"
        >
          {reset.isPending ? "Resetting…" : "Reset profile"}
        </button>
      </div>
      {query.isPending && (
        <p role="status" className="text-xs">
          Loading intelligence profile…
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      {!query.isError && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 md:grid-cols-2">
            {fields.map((field) => (
              <label key={field.key} className="block text-xs font-semibold">
                {field.title}
                <span className="mt-1 block font-normal text-muted-foreground">{field.hint}</span>
                <textarea
                  value={profile[field.key]}
                  onChange={(event) =>
                    setProfile((current) => ({ ...current, [field.key]: event.target.value }))
                  }
                  rows={4}
                  maxLength={2500}
                  className={fieldClass}
                  disabled={query.isPending || save.isPending || reset.isPending}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-muted-foreground">
              Revision {query.data?.revision ?? 0} · customer-confirmed
              {query.data?.updatedAt
                ? " · updated " + new Date(query.data.updatedAt).toLocaleDateString()
                : ""}
            </span>
            <button
              type="submit"
              disabled={query.isPending || save.isPending || reset.isPending}
              className="rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : "Save confirmed DNA"}
            </button>
          </div>
          {save.isError && (
            <p role="alert" className="text-xs text-destructive">
              {save.error.message}
            </p>
          )}
          {save.isSuccess && (
            <p role="status" className="text-xs text-primary">
              Confirmed intelligence saved.
            </p>
          )}
          {reset.isError && (
            <p role="alert" className="text-xs text-destructive">
              {reset.error.message}
            </p>
          )}
          {reset.isSuccess && (
            <p role="status" className="text-xs text-primary">
              Profile reset. Historical audit events were retained.
            </p>
          )}
        </form>
      )}
      {query.data && Object.keys(query.data.inferredProfile).length > 0 && (
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-xs font-semibold">
            AI-inferred observations · unconfirmed
          </summary>
          <pre className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">
            {JSON.stringify(query.data.inferredProfile, null, 2)}
          </pre>
        </details>
      )}
      {!!observed?.sampleSize && (
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-xs font-semibold">
            Creative Taste Engine · {observed.sampleSize} observed feedback signals
          </summary>
          <div className="mt-3 grid gap-3 md:grid-cols-3 text-xs">
            <div>
              <p className="font-semibold text-primary">Approved · {observed.approvedCount}</p>
              {observed.positiveSignals.map((s: string, i: number) => (
                <p key={i} className="mt-1 text-muted-foreground">
                  {s}
                </p>
              ))}
            </div>
            <div>
              <p className="font-semibold">Rejected · {observed.rejectedCount}</p>
              {observed.negativeSignals.map((s: string, i: number) => (
                <p key={i} className="mt-1 text-muted-foreground">
                  {s}
                </p>
              ))}
            </div>
            <div>
              <p className="font-semibold">Revision requests · {observed.revisionRequestCount}</p>
              {observed.revisionRequests.map((s: string, i: number) => (
                <p key={i} className="mt-1 text-muted-foreground">
                  {s}
                </p>
              ))}
            </div>
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">
            These are observed actions, not universal preferences. Project-specific feedback stays
            scoped to its project.
          </p>
        </details>
      )}
    </section>
  );
}
