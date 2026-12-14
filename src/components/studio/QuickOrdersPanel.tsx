import { captureCampaignLabels } from "@/lib/campaign-attribution";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { customerBriefSchema, type CustomerBrief } from "@/domain/quick-commerce";
import {
  listQuickOrdersFn,
  startQuickCheckoutFn,
  downloadQuickProductFn,
} from "@/lib/quick-orders.functions";

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export function QuickOrdersPanel() {
  const [selected, setSelected] = useState("");
  const [step, setStep] = useState(1);
  const [confirmed, setConfirmed] = useState(false);
  const [requestId, setRequestId] = useState<string>();
  const [brief, setBrief] = useState<CustomerBrief>({
    business: "",
    niche: "",
    audience: "",
    goal: "",
    language: "en",
    accent: "#FF6A00",
    contactEmail: "",
  });
  const query = useQuery({
    queryKey: ["quick-orders"],
    queryFn: async () => listQuickOrdersFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 15000,
    retry: false,
  });
  const chosen = query.data?.products.find((p) => p.code === selected);
  const checkout = useMutation({
    mutationFn: async () => {
      if (
        !chosen ||
        !confirmed ||
        !requestId ||
        (chosen.code !== "social_starter" && chosen.code !== "website_express")
      )
        throw new Error("Review the product and confirm before checkout");
      const campaign = captureCampaignLabels()["utm_content"];
      const validCampaign =
        campaign && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campaign)
          ? campaign
          : undefined;
      return startQuickCheckoutFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          requestId,
          offerCode: chosen.code,
          expectedPriceCents: chosen.priceCents,
          brief: customerBriefSchema.parse(brief),
          campaignId: validCampaign,
          confirmed: true,
        },
      });
    },
    onSuccess: (result) => {
      window.location.assign(result.url);
    },
  });
  const download = useMutation({
    mutationFn: async (orderId: string) =>
      downloadQuickProductFn({ data: { orderId }, headers: await getConsoleAuthHeaders() }),
    onSuccess: (result) => {
      const url = URL.createObjectURL(new Blob([result.output], { type: result.mime }));
      const link = document.createElement("a");
      link.href = url;
      link.download =
        result.mime === "text/html" ? "trinity-website.html" : "trinity-marketing-kit.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const change = (key: keyof CustomerBrief, value: string) => {
    if (key === "language" && value !== "en" && value !== "es") return;
    setBrief((prev) => ({ ...prev, [key]: value }));
    setConfirmed(false);
    setRequestId(undefined);
  };
  if (query.data && !query.data.enabled) return null;
  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-6 space-y-5">
      <header>
        <p className="eyebrow">— Trinity Express</p>
        <h2 className="font-display text-4xl">Built for your business.</h2>
        <p className="text-sm text-muted-foreground">
          Choose a product, tell us what makes your business different, and receive a personalized
          digital deliverable after payment.
        </p>
      </header>
      {query.isError && (
        <p className="text-sm text-destructive">Express products are temporarily unavailable.</p>
      )}
      {query.data?.enabled && (
        <>
          <div className="flex gap-2 text-xs">
            {["Choose", "Personalize", "Review"].map((name, i) => (
              <span
                key={name}
                className={
                  "flex-1 rounded-lg p-2 border " +
                  (step === i + 1 ? "border-primary text-primary" : "border-border")
                }
              >
                {i + 1}. {name}
              </span>
            ))}
          </div>
          {step === 1 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {query.data.products.map((p) => (
                <button
                  type="button"
                  key={p.code}
                  className="text-left rounded-xl border border-border hover:border-primary bg-background p-5"
                  onClick={() => {
                    setSelected(p.code);
                    setStep(2);
                    setRequestId(undefined);
                    setConfirmed(false);
                  }}
                >
                  <h3 className="font-semibold text-lg">{p.name}</h3>
                  <p className="text-primary text-2xl font-bold">{usd(p.priceCents)}</p>
                  <p className="text-sm mt-2">{p.scope}</p>
                </button>
              ))}
            </div>
          )}
          {step === 2 && (
            <div className="space-y-3">
              {(
                [
                  ["business", "What is your business called?"],
                  ["niche", "What do you sell or offer?"],
                  ["audience", "Who is your ideal customer?"],
                  ["goal", "What do you want this product to achieve?"],
                  [
                    "contactEmail",
                    "Public business contact email (used in your website if applicable)",
                  ],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block text-sm">
                  {label}
                  <input
                    type={key === "contactEmail" ? "email" : "text"}
                    className="block w-full rounded-lg border bg-background p-3"
                    value={brief[key]}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </label>
              ))}
              <label className="text-sm">
                Brand accent{" "}
                <input
                  type="color"
                  value={brief.accent}
                  onChange={(e) => change("accent", e.target.value)}
                />
              </label>
              <label className="text-sm ml-3">
                Language{" "}
                <select value={brief.language} onChange={(e) => change("language", e.target.value)}>
                  <option value="en">English</option>
                  <option value="es">Español</option>
                </select>
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => setStep(1)} className="border rounded-lg p-2">
                  Back
                </button>
                <button
                  type="button"
                  disabled={!customerBriefSchema.safeParse(brief).success}
                  className="rounded-full px-4 py-2 bg-primary text-primary-foreground disabled:opacity-50"
                  onClick={() => {
                    setRequestId(crypto.randomUUID());
                    setStep(3);
                  }}
                >
                  Review my product
                </button>
              </div>
            </div>
          )}
          {step === 3 && chosen && (
            <div className="space-y-3 rounded-xl bg-background border border-border p-4">
              <h3 className="text-lg font-semibold">
                {chosen.name} for {brief.business}
              </h3>
              <p className="text-sm">{chosen.scope}</p>
              <p className="text-2xl text-primary">{usd(chosen.priceCents)} · one-time</p>
              <p className="text-xs text-muted-foreground">
                You receive a digital HTML file or a structured JSON marketing kit, depending on the
                offer. No hosting, domain registration, rendered ads or ongoing management included.
                Payment is verified by Stripe before generation.
              </p>
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                I reviewed my brief, price and deliverable scope and want to proceed to Stripe
                checkout.
              </label>
              <button
                type="button"
                disabled={checkout.isPending}
                className="border rounded-lg p-2 mr-2"
                onClick={() => {
                  setStep(2);
                  setConfirmed(false);
                }}
              >
                Edit brief
              </button>
              <button
                type="button"
                disabled={!confirmed || checkout.isPending}
                className="rounded-full bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
                onClick={() => checkout.mutate()}
              >
                Continue to secure checkout
              </button>
              {checkout.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {checkout.error.message}
                </p>
              )}
            </div>
          )}
          <div className="space-y-2">
            <h3 className="font-semibold">Your orders and private downloads</h3>
            {query.data.orders.map((o) => (
              <article key={o.id} className="rounded-lg border border-border p-3 text-sm">
                <p>
                  {o.offer.replaceAll("_", " ")} · {usd(o.priceCents)} ·{" "}
                  {o.status.replaceAll("_", " ")}
                </p>
                {o.checkoutUrl && (
                  <a href={o.checkoutUrl} className="text-primary underline">
                    Resume checkout
                  </a>
                )}
                {o.status === "delivered" && (
                  <button
                    type="button"
                    disabled={download.isPending}
                    className="text-primary underline"
                    onClick={() => download.mutate(o.id)}
                  >
                    Download your product
                  </button>
                )}
                {o.needsReview && (
                  <p className="text-xs">Our team needs to review this order. Do not pay again.</p>
                )}
              </article>
            ))}
            {download.isError && (
              <p className="text-sm text-destructive">{download.error.message}</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
