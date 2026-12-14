import { useState } from "react";
import { z } from "zod";
import { hostedProfileSchema } from "@/domain/hosted-agent";

const identitySchema = z.object({
  email: z.string().trim().email().max(255),
  name: z.string().trim().min(1).max(120),
  business: z.string().trim().min(2).max(120),
});

const limitsSchema = z.object({
  turns: z.coerce.number().int().min(1).max(1000),
  days: z.coerce.number().int().min(1).max(90),
});

export type ClientDraft = {
  email: string;
  name: string;
  profile: z.infer<typeof hostedProfileSchema>;
  turns: number;
  days: number;
};

const initial = {
  email: "",
  name: "",
  business: "",
  objective: "sales",
  language: "en",
  tone: "Warm, clear and professional",
  approvedKnowledge:
    "Business facts are not yet supplied. Ask the business owner rather than guessing.",
  turns: "50",
  days: "30",
};

const field = "mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm";

export function ClientProvisionWizard({
  pending,
  created,
  onCreate,
  onReset,
}: {
  pending: boolean;
  created: boolean;
  onCreate: (draft: ClientDraft) => void;
  onReset: () => void;
}) {
  const [step, setStep] = useState(0);
  const [fields, setFields] = useState(initial);
  const [error, setError] = useState("");
  function update(key: keyof typeof initial, value: string) {
    setFields((previous) => ({ ...previous, [key]: value }));
  }
  if (created)
    return (
      <div className="space-y-3 rounded-lg border border-primary/40 p-4">
        <p className="font-semibold text-primary">Private client draft created.</p>
        <p className="text-sm">
          Ask the client to sign in and complete Teach your AI and My collection. Review the
          knowledge and activate access from the client list.
        </p>
        <button
          type="button"
          className="text-sm text-primary underline"
          onClick={() => {
            setFields(initial);
            setStep(0);
            setError("");
            onReset();
          }}
        >
          Add another client
        </button>
      </div>
    );
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const identity = identitySchema.safeParse({
          email: fields.email,
          name: fields.name,
          business: fields.business,
        });
        if (!identity.success) {
          setError("Enter a verified customer email and business name.");
          return;
        }
        if (step === 0) {
          setStep(1);
          setError("");
          return;
        }
        const profile = hostedProfileSchema.safeParse({
          business: fields.business,
          objective: fields.objective,
          language: fields.language,
          tone: fields.tone,
          approvedKnowledge: fields.approvedKnowledge,
        });
        if (!profile.success) {
          setError("Check the language, tone and business facts.");
          return;
        }
        if (step === 1) {
          setStep(2);
          setError("");
          return;
        }
        const limits = limitsSchema.safeParse({ turns: fields.turns, days: fields.days });
        if (!limits.success) {
          setError("Check the response allowance and access duration.");
          return;
        }
        setError("");
        onCreate({
          email: identity.data.email,
          name: identity.data.name,
          profile: profile.data,
          ...limits.data,
        });
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        {["Business", "Education", "Access"].map((label, index) => (
          <div
            key={label}
            aria-current={step === index ? "step" : undefined}
            className={`rounded-lg border p-2 text-center text-xs ${step === index ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
          >
            {index + 1}. {label}
          </div>
        ))}
      </div>
      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Verified client email
            <input
              type="email"
              value={fields.email}
              onChange={(e) => update("email", e.target.value)}
              required
              maxLength={255}
              className={field}
            />
          </label>
          <label className="text-sm">
            Business name
            <input
              value={fields.business}
              onChange={(e) => update("business", e.target.value)}
              required
              maxLength={120}
              className={field}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Assistant name
            <input
              value={fields.name}
              onChange={(e) => update("name", e.target.value)}
              required
              maxLength={120}
              placeholder="Your client's business assistant"
              className={field}
            />
          </label>
        </div>
      )}
      {step === 1 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Objective
            <select
              value={fields.objective}
              onChange={(e) => update("objective", e.target.value)}
              className={field}
            >
              <option value="sales">Sales guidance</option>
              <option value="customer_service">Customer service</option>
              <option value="business_guidance">Business guidance</option>
            </select>
          </label>
          <label className="text-sm">
            Language
            <select
              value={fields.language}
              onChange={(e) => update("language", e.target.value)}
              className={field}
            >
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="bilingual">Bilingual</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            Voice and tone
            <input
              value={fields.tone}
              onChange={(e) => update("tone", e.target.value)}
              required
              maxLength={300}
              className={field}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Initial business knowledge
            <textarea
              value={fields.approvedKnowledge}
              onChange={(e) => update("approvedKnowledge", e.target.value)}
              required
              minLength={20}
              maxLength={12000}
              rows={6}
              className={field}
            />
          </label>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Paste confirmed business facts only. If you do not have the brief yet, keep the explicit
            unknown-information placeholder and leave the assistant in draft until the client
            submits her knowledge.
          </p>
        </div>
      )}
      {step === 2 && (
        <div className="space-y-3">
          <div className="rounded-lg border border-border p-3 text-sm">
            <strong>{fields.business}</strong>
            <p>
              {fields.name} · {fields.email}
            </p>
            <p className="text-muted-foreground">
              Private guidance assistant. No external actions or automatic charges.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Total response allowance
              <input
                type="number"
                value={fields.turns}
                onChange={(e) => update("turns", e.target.value)}
                min={1}
                max={1000}
                required
                className={field}
              />
            </label>
            <label className="text-sm">
              Access duration (days)
              <input
                type="number"
                value={fields.days}
                onChange={(e) => update("days", e.target.value)}
                min={1}
                max={90}
                required
                className={field}
              />
            </label>
          </div>
          <label className="flex gap-2 text-xs">
            <input type="checkbox" required />I confirm this is the correct verified client and
            understand that creating a draft does not authorize external operations.
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-3">
        {step > 0 && (
          <button
            type="button"
            disabled={pending}
            className="text-sm text-muted-foreground"
            onClick={() => {
              setStep(step - 1);
              setError("");
            }}
          >
            Back
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className="ml-auto rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {step < 2 ? "Continue" : pending ? "Creating…" : "Create private draft"}
        </button>
      </div>
    </form>
  );
}
