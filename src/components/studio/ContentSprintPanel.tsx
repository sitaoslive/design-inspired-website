import { useMutation, useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getSprintOrdersFn, startSprintCheckoutFn } from "@/lib/content-sprint.functions";
import { sprintAsText, sprintBriefSchema, type SprintBrief } from "@/domain/content-sprint";
import { captureCampaignLabels } from "@/lib/campaign-attribution.client";
import { useState } from "react";

export function ContentSprintPanel() {
  const [requestId, setRequestId] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");
  const query = useQuery({
    queryKey: ["content-sprint-orders"],
    queryFn: async () => getSprintOrdersFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 20000,
  });
  const checkout = useMutation({
    mutationFn: async (data: {
      requestId: string;
      brief: SprintBrief;
      attribution: Record<string, string>;
    }) => startSprintCheckoutFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: (data) => window.location.assign(data.url),
  });
  const pending = query.data?.orders.find((order) => order.status === "pending");
  if (!query.data?.enabled && !query.data?.orders.length) return null;
  return (
    <section className="space-y-5 rounded-2xl border border-primary/50 bg-card p-6">
      <div>
        <p className="eyebrow">— Trinity personalized products</p>
        <h2 className="font-display text-3xl">
          7-Day Content Sprint <span className="text-primary">$27</span>
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A tailored week of hooks, scripts, captions, creative direction and measurable calls to
          action. One payment. No subscription.
        </p>
      </div>
      {query.data?.enabled && !pending && (
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const parsed = sprintBriefSchema.safeParse(Object.fromEntries(f.entries()));
            if (!parsed.success) {
              setLocalError("Complete the business, audience and offer fields.");
              return;
            }
            setLocalError("");
            const id = requestId ?? crypto.randomUUID();
            setRequestId(id);
            checkout.mutate({
              requestId: id,
              brief: parsed.data,
              attribution: cleanAttribution(
                Object.fromEntries(new URLSearchParams(window.location.search)),
              ),
            });
          }}
        >
          <label className="text-sm">
            Business name
            <input
              name="business"
              required
              maxLength={120}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            />
          </label>
          <label className="text-sm">
            Your audience
            <input
              name="audience"
              required
              minLength={5}
              maxLength={400}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            />
          </label>
          <label className="text-sm md:col-span-2">
            What do you sell?
            <textarea
              name="offer"
              required
              minLength={5}
              maxLength={400}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            />
          </label>
          <label className="text-sm">
            Goal
            <select
              name="goal"
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            >
              <option value="more_enquiries">More enquiries</option>
              <option value="more_sales">More sales</option>
              <option value="brand_awareness">Brand awareness</option>
            </select>
          </label>
          <label className="text-sm">
            Channel
            <select
              name="channel"
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            >
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube Shorts</option>
              <option value="both">Both</option>
            </select>
          </label>
          <label className="text-sm">
            Language
            <select
              name="language"
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            >
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </label>
          <label className="text-sm">
            Extra verified product facts (optional)
            <textarea
              name="facts"
              maxLength={600}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-3"
            />
          </label>
          <p className="text-xs text-muted-foreground md:col-span-2">
            We use your brief to generate the plan after verified payment. It is delivered here when
            ready; no posting, ads or video rendering are included. Do not include confidential
            customer data.
          </p>
          <button
            type="submit"
            disabled={checkout.isPending}
            className="rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {checkout.isPending ? "Preparing checkout…" : "Buy Content Sprint · $27"}
          </button>
        </form>
      )}
      {localError && (
        <p role="alert" className="text-sm text-destructive">
          {localError}
        </p>
      )}
      {checkout.isError && (
        <p role="alert" className="text-sm text-destructive">
          {checkout.error.message}
        </p>
      )}
      {query.data?.orders.map((order) => (
        <article
          key={order.id}
          className="space-y-3 rounded-xl border border-border bg-background p-4"
        >
          <p className="font-semibold">
            {order.brief.business} ·{" "}
            {order.status === "paid" || order.status === "generating"
              ? "Preparing your plan"
              : order.status}
          </p>
          {order.status === "pending" && query.data.enabled && (
            <button
              type="button"
              disabled={checkout.isPending}
              onClick={() =>
                checkout.mutate({
                  requestId: order.requestId,
                  brief: order.brief,
                  attribution: order.attribution,
                })
              }
              className="text-sm text-primary underline"
            >
              Resume payment
            </button>
          )}
          {order.status === "review" && (
            <p className="text-xs">
              Your order requires review. Contact support with order ID {order.id}.
            </p>
          )}
          {order.result && (
            <>
              <p className="text-sm">{order.result.positioning}</p>
              {order.result.days.map((day) => (
                <details key={day.day} className="rounded-lg border border-border p-3 text-sm">
                  <summary className="cursor-pointer font-semibold">
                    Day {day.day} · {day.hook}
                  </summary>
                  <p className="mt-2">Format: {day.format}</p>
                  <p>Script: {day.script}</p>
                  <p>Caption: {day.caption}</p>
                  <p>Visual direction: {day.visualDirection}</p>
                  <p>CTA: {day.callToAction}</p>
                  <p>Metric: {day.metric}</p>
                </details>
              ))}
              <button
                type="button"
                className="rounded-full border border-primary px-4 py-2 text-sm text-primary"
                onClick={() => {
                  if (!order.result) return;
                  const url = URL.createObjectURL(
                    new Blob([sprintAsText(order.result)], { type: "text/plain;charset=utf-8" }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "trinity-content-sprint.txt";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Download complete plan
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
