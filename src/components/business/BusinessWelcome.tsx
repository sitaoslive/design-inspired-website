import { useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import type { CustomerBusinessProfileInput } from "@/domain/customer-business";

const ambitions = [
  "Grow my sales",
  "Win more customers",
  "Get my time back",
  "Build a stronger brand",
  "Run my business better",
] as const;

export function BusinessWelcome({
  saving,
  onSave,
}: {
  saving: boolean;
  onSave: (profile: CustomerBusinessProfileInput) => void;
}) {
  const [step, setStep] = useState(1);
  const [businessName, setBusinessName] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [industry, setIndustry] = useState("");
  const [goal, setGoal] = useState("");
  return (
    <section className="relative isolate mx-auto max-w-5xl overflow-hidden rounded-3xl border border-primary/30 bg-card p-7 md:p-14">
      <div className="pointer-events-none absolute inset-0 -z-10 trinity-glow-panel" />
      <div className="mb-9 flex items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-xs font-bold tracking-widest text-primary">
          <Sparkles className="size-5" /> MUSE / FIRST CONNECTION
        </span>
        <span className="text-xs text-muted-foreground">0{step} / 02</span>
      </div>
      <div className="mb-8 flex gap-2" aria-label={`Step ${step} of 2`}>
        <div className="h-1 flex-1 rounded-full bg-primary" />
        <div className={`h-1 flex-1 rounded-full ${step === 2 ? "bg-primary" : "bg-border"}`} />
      </div>
      {step === 1 ? (
        <form
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            setStep(2);
          }}
        >
          <h1 className="max-w-3xl font-display text-5xl leading-[.9] md:text-7xl">
            Meet the intelligence <span className="text-primary">in your corner.</span>
          </h1>
          <p className="max-w-xl text-sm leading-7 text-muted-foreground">
            I'm MUSE. Let's start with the essentials. You can add the rest when it becomes
            relevant.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm">
              Business name
              <input
                required
                maxLength={160}
                value={businessName}
                onChange={(event) => setBusinessName(event.target.value)}
                className="mt-2 w-full rounded-xl border border-border bg-background p-4"
                placeholder="Your business"
              />
            </label>
            <label className="text-sm">
              What industry are you in?
              <input
                required
                maxLength={120}
                value={industry}
                onChange={(event) => setIndustry(event.target.value)}
                className="mt-2 w-full rounded-xl border border-border bg-background p-4"
                placeholder="Retail, consulting, hospitality…"
              />
            </label>
            <label className="text-sm md:col-span-2">
              Website (optional)
              <input
                type="url"
                maxLength={2048}
                value={websiteUrl}
                onChange={(event) => setWebsiteUrl(event.target.value)}
                className="mt-2 w-full rounded-xl border border-border bg-background p-4"
                placeholder="https://yourbusiness.com"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={!businessName.trim() || !industry.trim()}
            className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            Continue <ArrowRight className="size-4" />
          </button>
        </form>
      ) : (
        <div className="space-y-6">
          <h1 className="font-display text-5xl leading-[.9] md:text-7xl">
            What would change everything <span className="text-primary">for {businessName}?</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Choose one ambition. We'll use it to personalize your workspace.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {ambitions.map((ambition) => (
              <button
                key={ambition}
                type="button"
                aria-pressed={goal === ambition}
                onClick={() => setGoal(ambition)}
                className={`flex items-center justify-between gap-3 rounded-2xl border p-5 text-left font-semibold transition ${goal === ambition ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:border-primary/50"}`}
              >
                {ambition} <ArrowRight className="size-4 shrink-0" />
              </button>
            ))}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Your reporting currency starts at USD and time zone follows your browser if available.
            You can edit both in My Business. No services are connected or paid for during setup.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              disabled={saving}
              className="inline-flex items-center gap-2 text-sm text-muted-foreground"
            >
              <ArrowLeft className="size-4" /> Back
            </button>
            <button
              type="button"
              disabled={!goal || saving}
              onClick={() =>
                onSave({
                  businessName: businessName.trim(),
                  websiteUrl: websiteUrl.trim(),
                  industry: industry.trim(),
                  description: "",
                  targetCustomer: "",
                  primaryGoal: goal,
                  companySize: "",
                  currency: "USD",
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                })
              }
              className="inline-flex items-center gap-3 rounded-full bg-primary px-7 py-4 font-semibold text-primary-foreground disabled:opacity-50"
            >
              {saving ? "Preparing your workspace…" : "Meet your MUSE"}{" "}
              <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
