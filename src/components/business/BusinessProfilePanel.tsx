import { useEffect, useRef, useState, type FormEvent } from "react";
import { Building2, Plus, Save, Target } from "lucide-react";
import type {
  BusinessPriority,
  CustomerBusinessGoal,
  CustomerBusinessGoalInput,
  CustomerBusinessProfile,
  CustomerBusinessProfileInput,
} from "@/domain/customer-business";

interface BusinessProfilePanelProps {
  profile: CustomerBusinessProfile | null;
  goals: CustomerBusinessGoal[];
  saving: boolean;
  creatingGoal: boolean;
  onSave: (input: CustomerBusinessProfileInput) => void;
  onCreateGoal: (input: CustomerBusinessGoalInput) => void;
}

function priorityFromInput(value: string): BusinessPriority {
  if (value === "low" || value === "high" || value === "urgent") return value;
  return "normal";
}

const inputClass =
  "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none transition focus:border-primary/60";
const labelClass = "mb-1.5 block text-xs font-semibold text-muted-foreground";

export function BusinessProfilePanel(props: BusinessProfilePanelProps) {
  const [businessName, setBusinessName] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [targetCustomer, setTargetCustomer] = useState("");
  const [primaryGoal, setPrimaryGoal] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [timezone, setTimezone] = useState("America/Bogota");
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDescription, setGoalDescription] = useState("");
  const [goalMetric, setGoalMetric] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalDueDate, setGoalDueDate] = useState("");
  const [goalPriority, setGoalPriority] = useState<BusinessPriority>("normal");
  const syncedProfileVersion = useRef<string | null>(null);

  useEffect(() => {
    if (!props.profile || syncedProfileVersion.current === props.profile.updatedAt) return;
    syncedProfileVersion.current = props.profile.updatedAt;
    setBusinessName(props.profile.businessName);
    setWebsiteUrl(props.profile.websiteUrl);
    setIndustry(props.profile.industry);
    setDescription(props.profile.description);
    setTargetCustomer(props.profile.targetCustomer);
    setPrimaryGoal(props.profile.primaryGoal);
    setCompanySize(props.profile.companySize);
    setCurrency(props.profile.currency);
    setTimezone(props.profile.timezone);
  }, [props.profile]);

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSave({
      businessName,
      websiteUrl,
      industry,
      description,
      targetCustomer,
      primaryGoal,
      companySize,
      currency,
      timezone,
    });
  }

  function createGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = goalTarget.trim() ? Number(goalTarget) : undefined;
    if (target !== undefined && !Number.isFinite(target)) return;
    props.onCreateGoal({
      title: goalTitle,
      description: goalDescription,
      metric: goalMetric,
      ...(target !== undefined ? { targetValue: target } : {}),
      ...(goalDueDate ? { dueDate: goalDueDate } : {}),
      priority: goalPriority,
    });
    setGoalTitle("");
    setGoalDescription("");
    setGoalMetric("");
    setGoalTarget("");
    setGoalDueDate("");
    setGoalPriority("normal");
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-border bg-card p-6 md:p-8">
        <div className="flex items-start gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Building2 className="size-5" />
          </div>
          <div>
            <p className="eyebrow">— Company Brain</p>
            <h1 className="mt-2 font-display text-4xl md:text-5xl">
              {props.profile ? "Your business context." : "Let's understand your business."}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
              This is the verified foundation MUSE uses to make useful recommendations. You control
              the information, and AI-generated assumptions are never stored as confirmed facts.
            </p>
          </div>
        </div>
        <form className="mt-7 space-y-4" onSubmit={saveProfile}>
          <div className="grid gap-4 md:grid-cols-2">
            <label>
              <span className={labelClass}>Business name *</span>
              <input
                required
                maxLength={160}
                value={businessName}
                onChange={(event) => setBusinessName(event.target.value)}
                className={inputClass}
                placeholder="Your company name"
              />
            </label>
            <label>
              <span className={labelClass}>Website</span>
              <input
                type="url"
                maxLength={2048}
                value={websiteUrl}
                onChange={(event) => setWebsiteUrl(event.target.value)}
                className={inputClass}
                placeholder="https://yourbusiness.com"
              />
            </label>
            <label>
              <span className={labelClass}>Industry *</span>
              <input
                required
                maxLength={120}
                value={industry}
                onChange={(event) => setIndustry(event.target.value)}
                className={inputClass}
                placeholder="e.g. Beauty, SaaS, hospitality"
              />
            </label>
            <label>
              <span className={labelClass}>Company size</span>
              <select
                value={companySize}
                onChange={(event) => setCompanySize(event.target.value)}
                className={inputClass}
              >
                <option value="">Select size</option>
                <option value="solo">Just me</option>
                <option value="2-10">2–10 people</option>
                <option value="11-50">11–50 people</option>
                <option value="51-200">51–200 people</option>
                <option value="201+">201+ people</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className={labelClass}>What does your business do?</span>
            <textarea
              rows={3}
              maxLength={4000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={inputClass}
              placeholder="Describe your products, services and how the business makes money."
            />
          </label>
          <label className="block">
            <span className={labelClass}>Who is your ideal customer?</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={targetCustomer}
              onChange={(event) => setTargetCustomer(event.target.value)}
              className={inputClass}
              placeholder="The people or businesses you want to reach."
            />
          </label>
          <label className="block">
            <span className={labelClass}>Your most important business goal</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={primaryGoal}
              onChange={(event) => setPrimaryGoal(event.target.value)}
              className={inputClass}
              placeholder="What would make the next 90 days a success?"
            />
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label>
              <span className={labelClass}>Reporting currency</span>
              <select
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                className={inputClass}
              >
                <option value="USD">USD — US Dollar</option>
                <option value="COP">COP — Colombian Peso</option>
                <option value="EUR">EUR — Euro</option>
                <option value="GBP">GBP — British Pound</option>
                <option value="MXN">MXN — Mexican Peso</option>
              </select>
            </label>
            <label>
              <span className={labelClass}>Time zone</span>
              <input
                maxLength={80}
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                className={inputClass}
                placeholder="America/Bogota"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <p className="max-w-xl text-xs text-muted-foreground">
              You can update this at any time. Only information you enter here is treated as
              customer-confirmed business knowledge.
            </p>
            <button
              type="submit"
              disabled={props.saving || !businessName.trim() || !industry.trim()}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-xs font-bold uppercase tracking-widest text-primary-foreground transition hover:brightness-110 disabled:opacity-50"
            >
              <Save className="size-4" />
              {props.saving ? "Saving…" : "Save business profile"}
            </button>
          </div>
        </form>
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.8fr_1.2fr]">
        <div className="rounded-3xl border border-border bg-card p-6">
          <div className="flex items-center gap-2 text-primary">
            <Target className="size-4" />
            <p className="eyebrow">— Goal engine</p>
          </div>
          <h2 className="mt-2 font-display text-3xl">What are we working towards?</h2>
          <form className="mt-5 space-y-3" onSubmit={createGoal}>
            <label className="block">
              <span className={labelClass}>Goal *</span>
              <input
                required
                maxLength={180}
                value={goalTitle}
                onChange={(event) => setGoalTitle(event.target.value)}
                className={inputClass}
                placeholder="e.g. Grow qualified leads"
              />
            </label>
            <label className="block">
              <span className={labelClass}>Description</span>
              <textarea
                rows={2}
                maxLength={2000}
                value={goalDescription}
                onChange={(event) => setGoalDescription(event.target.value)}
                className={inputClass}
                placeholder="What does success look like?"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className={labelClass}>Metric</span>
                <input
                  maxLength={120}
                  value={goalMetric}
                  onChange={(event) => setGoalMetric(event.target.value)}
                  className={inputClass}
                  placeholder="e.g. qualified leads"
                />
              </label>
              <label>
                <span className={labelClass}>Target value</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={goalTarget}
                  onChange={(event) => setGoalTarget(event.target.value)}
                  className={inputClass}
                  placeholder="Optional"
                />
              </label>
              <label>
                <span className={labelClass}>Target date</span>
                <input
                  type="date"
                  value={goalDueDate}
                  onChange={(event) => setGoalDueDate(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label>
                <span className={labelClass}>Priority</span>
                <select
                  value={goalPriority}
                  onChange={(event) => setGoalPriority(priorityFromInput(event.target.value))}
                  className={inputClass}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              disabled={props.creatingGoal || !goalTitle.trim()}
              className="inline-flex items-center gap-2 rounded-full border border-primary/50 px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              <Plus className="size-4" />
              {props.creatingGoal ? "Adding…" : "Add business goal"}
            </button>
          </form>
        </div>
        <div className="rounded-3xl border border-border bg-card p-6">
          <p className="eyebrow">— Active outcomes</p>
          <h2 className="mt-2 font-display text-3xl">Your goals</h2>
          {props.goals.length === 0 ? (
            <p className="mt-5 rounded-2xl bg-background p-4 text-sm text-muted-foreground">
              Add your first goal. MUSE will use it to prioritise recommendations and tasks.
            </p>
          ) : (
            <div className="mt-5 space-y-3">
              {props.goals.map((goal) => (
                <article key={goal.id} className="rounded-2xl border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{goal.title}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {goal.description || goal.metric || "Business outcome"}
                      </p>
                    </div>
                    <span className="rounded-full border border-primary/30 px-3 py-1 text-[10px] uppercase tracking-widest text-primary">
                      {goal.priority}
                    </span>
                  </div>
                  {(goal.metric || goal.targetValue !== null) && (
                    <p className="mt-3 text-xs text-muted-foreground">
                      {goal.metric || "Target"}
                      {goal.targetValue !== null ? ` · target ${goal.targetValue}` : ""}
                      {goal.currentValue !== null ? ` · current ${goal.currentValue}` : ""}
                    </p>
                  )}
                  {goal.dueDate && (
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      Target date: {goal.dueDate}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
