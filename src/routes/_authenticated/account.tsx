import { CustomerBusinessWorkspace } from "@/components/business/CustomerBusinessWorkspace";
import { AccountProjectsSection } from "@/components/studio/AccountProjectsSection";
import { CustomerBillingPanel } from "@/components/studio/CustomerBillingPanel";
import { CustomerIntelligencePanel } from "@/components/studio/CustomerIntelligencePanel";
import { AccountSecurityPanel } from "@/components/studio/AccountSecurityPanel";
import { BrandKnowledgePanel } from "@/components/studio/BrandKnowledgePanel";
import { BrandMaterialsPanel } from "@/components/studio/BrandMaterialsPanel";
import { CustomerBrandLibrary } from "@/components/studio/CustomerBrandLibrary";
import { listCustomerBrandsFn } from "@/lib/customer-brands.functions";
import { buildDiscovery } from "@/domain/adaptive-onboarding";
import { BrandDiscoveryPanel } from "@/components/studio/BrandDiscoveryPanel";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, mySelectionQuery, plansQuery, savePlanSelection } from "@/lib/plans";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { createCustomerProjectFn, listCustomerProjectsFn } from "@/lib/customer-projects.functions";
import {
  extractBrandDnaFromWebsiteFn,
  getCustomerWorkspaceExtrasFn,
  saveBrandDnaFn,
} from "@/lib/studios.functions";
import { CustomerSupportPanel } from "@/components/studio/CustomerSupportPanel";
import { UniversalCreateCard } from "@/components/studio/UniversalCreateCard";
import { buildCustomerNotifications } from "@/domain/service-catalogue";

export const Route = createFileRoute("/_authenticated/account")({
  component: Account,
  head: () => ({
    meta: [
      { title: "Your business workspace — Trinity AI" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

function AccountSettingsPanel() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const plans = useQuery(plansQuery);
  const mine = useQuery(mySelectionQuery);
  const projectsQuery = useQuery({
    queryKey: ["customer-projects"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return listCustomerProjectsFn({ headers });
    },
  });
  const extrasQuery = useQuery({
    queryKey: ["customer-workspace-extras"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getCustomerWorkspaceExtrasFn({ headers });
    },
  });

  const brandsQuery = useQuery({
    queryKey: ["customer-brands"],
    queryFn: async () => listCustomerBrandsFn({ headers: await getConsoleAuthHeaders() }),
  });

  const [dnaBrand, setDnaBrand] = useState("");
  const [dnaAudience, setDnaAudience] = useState("");
  const [dnaTone, setDnaTone] = useState("");
  const [dnaColors, setDnaColors] = useState("");
  const [dnaStyle, setDnaStyle] = useState("");
  const [dnaWebsiteUrl, setDnaWebsiteUrl] = useState("");
  const [websiteText, setWebsiteText] = useState("");
  const [dnaNotes, setDnaNotes] = useState("");
  const [dnaSavedMsg, setDnaSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    const dna = extrasQuery.data?.brandDna;
    if (dna) {
      setDnaBrand(dna.brand_name);
      setDnaAudience(dna.audience);
      setDnaTone(dna.tone);
      setDnaColors(dna.colors);
      setDnaStyle(dna.visual_style);
      setDnaNotes(dna.references_notes);
    }
  }, [extrasQuery.data?.brandDna]);

  useEffect(() => {
    const raw = sessionStorage.getItem("trinity_pending_plan");
    if (!raw) return;
    sessionStorage.removeItem("trinity_pending_plan");
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "title" in parsed &&
        "brandName" in parsed &&
        "bestFitStudio" in parsed
      ) {
        const rec = Object.fromEntries(Object.entries(parsed));
        void getConsoleAuthHeaders().then((headers) =>
          createCustomerProjectFn({
            data: {
              title: String(rec["title"]),
              brandName: String(rec["brandName"]),
              bestFitStudio: String(rec["bestFitStudio"]),
              goals: typeof rec["goals"] === "string" ? rec["goals"] : "",
              recommendedStudios: Array.isArray(rec["recommendedStudios"])
                ? rec["recommendedStudios"].filter((s): s is string => typeof s === "string")
                : undefined,
            },
            headers,
          }).then(() => qc.invalidateQueries({ queryKey: ["customer-projects"] })),
        );
      }
    } catch {
      // Ignore malformed pending plan
    }
  }, [qc]);

  const dnaMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return saveBrandDnaFn({
        data: {
          brand_name: dnaBrand,
          audience: dnaAudience,
          tone: dnaTone,
          colors: dnaColors,
          visual_style: dnaStyle,
          references_notes: dnaNotes,
        },
        headers,
      });
    },
    onSuccess: async () => {
      setDnaSavedMsg("Trinity Brand DNA saved.");
      await qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] });
    },
  });

  const extractDnaMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return extractBrandDnaFromWebsiteFn({
        data: { websiteUrl: dnaWebsiteUrl.trim(), websiteText },
        headers,
      });
    },
    onSuccess: (res) => {
      setDnaBrand((prev) => (prev.trim() ? prev : res.brand_name));
      setDnaNotes((prev) =>
        [prev.trim(), res.references_notes].filter(Boolean).join("\n\n").slice(0, 2000),
      );
      setDnaSavedMsg(
        "Website evidence added to the editable reference notes. Review and save your Brand DNA; no website was fetched and no missing facts were inferred.",
      );
    },
    onError: (err) => setDnaSavedMsg(err.message),
  });

  const save = useMutation({
    mutationFn: savePlanSelection,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["plan-selection"] }),
        qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
      ]);
    },
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  const current = plans.data?.find((p) => p.slug === mine.data?.plan_slug);
  const projects = projectsQuery.data?.projects ?? [];
  const savedDna = extrasQuery.data?.brandDna;
  const discoveryReady =
    !!savedDna?.discovery &&
    buildDiscovery(savedDna.discovery.industry, savedDna.discovery.answers).ready;
  const nextAction = !savedDna
    ? {
        href: "#brand-profile",
        label: "Set up my brand",
        detail: "Tell us your brand name and audience.",
      }
    : !discoveryReady
      ? {
          href: "#business-discovery",
          label: "Personalise my business",
          detail: "Answer a few questions about your business and goals.",
        }
      : !projects.length
        ? {
            href: "#creative-projects",
            label: "Set my business priorities",
            detail: "Organise your business goals and the work that matters next.",
          }
        : {
            href: "#create",
            label: "Review my next priorities",
            detail: "Tell MUSE what you want to achieve and Trinity will organise the next steps.",
          };
  const notifications = buildCustomerNotifications({
    creditsBalance: extrasQuery.data?.creditsBalance ?? 0,
    hasBrandDna: Boolean(extrasQuery.data?.brandDna?.brand_name),
    projectCount: projects.length,
  });

  return (
    <section className="mx-auto max-w-5xl px-5 pb-28 pt-36">
      <p className="eyebrow">— Your account</p>
      <h1 className="mt-4 font-display text-5xl md:text-7xl">
        {current ? (
          <>
            Your selected plan: <span className="text-primary">{current.name}.</span>
          </>
        ) : (
          "Pick your plan."
        )}
      </h1>
      {current && (
        <div className="mt-4 flex flex-wrap items-center gap-4 text-muted-foreground">
          <span>
            {formatPrice(current.monthly_price_cents)} / month · preference saved; payment status
            not verified
          </span>
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-card px-3 py-1.5 font-mono text-xs text-primary">
            {extrasQuery.data?.creditsBalance ?? 0} creative credits
          </span>
          <Link
            to="/studio"
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
          >
            Open Creative Studio
          </Link>
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-primary/40 bg-card p-6 space-y-4">
        <p className="eyebrow">— Your business setup</p>
        <h2 className="font-display text-3xl">
          {savedDna ? `Create for ${savedDna.brand_name}` : "Welcome to your business workspace"}
        </h2>
        {extrasQuery.isPending || projectsQuery.isPending ? (
          <p role="status">Loading your workspace…</p>
        ) : extrasQuery.isError || projectsQuery.isError ? (
          <p role="alert" className="text-destructive text-sm">
            Could not load your workspace.{" "}
            <button
              type="button"
              onClick={() => {
                void extrasQuery.refetch();
                void projectsQuery.refetch();
              }}
              className="underline"
            >
              Retry
            </button>
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{nextAction.detail}</p>
            <a
              href={nextAction.href}
              className="inline-flex rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground"
            >
              {nextAction.label}
            </a>
            <div className="grid gap-2 sm:grid-cols-4">
              {[
                { label: "Brand profile", href: "#brand-profile", done: !!savedDna },
                { label: "Business discovery", href: "#business-discovery", done: discoveryReady },
                { label: "Projects", href: "#creative-projects", done: projects.length > 0 },
                { label: "Create", href: "#create", done: !!extrasQuery.data?.assets.length },
              ].map((step) => (
                <a
                  key={step.href}
                  href={step.href}
                  className="rounded-xl border border-border px-3 py-2 text-xs flex items-center gap-2"
                >
                  {step.done ? (
                    <CheckCircle2 className="size-4 text-primary" />
                  ) : (
                    <Circle className="size-4" />
                  )}
                  {step.label}
                </a>
              ))}
            </div>
          </>
        )}
      </section>
      <CustomerBillingPanel />
      <CustomerIntelligencePanel brandName={savedDna?.brand_name ?? "Primary business"} />
      {extrasQuery.data?.serviceEntitlements?.length ? (
        <section className="mt-6 rounded-2xl border border-border bg-card p-5 space-y-3">
          <p className="eyebrow">— Contracted studio access</p>
          <h2 className="font-display text-2xl">Your individual service allowances</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {extrasQuery.data.serviceEntitlements.map((grant) => (
              <div key={grant.id} className="rounded-xl border border-border p-3 text-sm">
                <p className="font-semibold">{grant.serviceKey.replaceAll("_", " ")}</p>
                <p className="text-xs text-muted-foreground">
                  {grant.remainingUnits} of {grant.allowanceUnits} remaining · {grant.periodUnit}
                </p>
                {grant.expiresAt && (
                  <p className="text-[11px] text-muted-foreground">
                    Expires {new Date(grant.expiresAt).toLocaleDateString()}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <AccountSecurityPanel />
      <details className="mt-6 rounded-xl border border-border p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          Plan preferences and pricing
        </summary>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {plans.data?.map((p) => {
            const active = p.slug === mine.data?.plan_slug;
            return (
              <button
                key={p.slug}
                type="button"
                disabled={save.isPending || active}
                onClick={() => save.mutate(p.slug)}
                className={`rounded-2xl border bg-card p-6 text-left transition ${
                  active ? "border-primary shadow-glow" : "border-border hover:border-primary"
                }`}
              >
                <p className="eyebrow">{active ? "Current plan" : "Switch"}</p>
                <p className="mt-3 font-display text-3xl">{p.name}</p>
                <p className="mt-2 font-display text-2xl text-primary">
                  {formatPrice(p.monthly_price_cents)}
                  <span className="ml-1 font-sans text-sm text-muted-foreground">/ mo</span>
                </p>
              </button>
            );
          })}
        </div>
        {save.isError && <p className="mt-4 text-sm text-destructive">{save.error.message}</p>}
      </details>

      {notifications.length > 0 && (
        <div className="mt-6 space-y-2">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
                n.level === "warning"
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              <span>{n.message}</span>
              <Link
                to={n.to}
                className="font-bold uppercase tracking-wider text-primary hover:underline"
              >
                {n.actionLabel}
              </Link>
            </div>
          ))}
        </div>
      )}

      <div id="create" className="scroll-mt-28">
        <UniversalCreateCard
          key={savedDna?.discovery?.industry ?? "general"}
          brandIndustryHint={savedDna?.discovery?.industry || dnaStyle || dnaAudience}
        />
      </div>

      {/* Trinity Brand DNA */}
      <div
        id="brand-profile"
        className="scroll-mt-28 mt-16 rounded-2xl border border-border bg-card p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">— Trinity Brand DNA</p>
            <h2 className="mt-1 font-display text-3xl">Your Brand Code</h2>
          </div>
          {dnaSavedMsg && <span className="text-xs text-primary">{dnaSavedMsg}</span>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            placeholder="Website address (https://...)"
            value={dnaWebsiteUrl}
            onChange={(e) => setDnaWebsiteUrl(e.target.value)}
            className="flex-1 rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <button
            type="button"
            disabled={!dnaWebsiteUrl.trim() || extractDnaMut.isPending}
            onClick={() => extractDnaMut.mutate()}
            className="rounded-full border border-primary/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary hover:bg-primary/10 disabled:opacity-50"
          >
            {extractDnaMut.isPending ? "Preparing…" : "Add website evidence"}
          </button>
        </div>
        <label className="block text-xs">
          Optional website excerpt (paste actual page text)
          <textarea
            value={websiteText}
            onChange={(e) => setWebsiteText(e.target.value)}
            maxLength={1400}
            rows={3}
            className="mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm"
            placeholder="Paste an About or product description. Trinity preserves the source; it does not fetch arbitrary URLs."
          />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <input
            placeholder="Brand name"
            value={dnaBrand}
            onChange={(e) => setDnaBrand(e.target.value)}
            className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <input
            placeholder="Target audience"
            value={dnaAudience}
            onChange={(e) => setDnaAudience(e.target.value)}
            className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <input
            placeholder="Brand tone (e.g. Bold, cinematic, minimal)"
            value={dnaTone}
            onChange={(e) => setDnaTone(e.target.value)}
            className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <input
            placeholder="Signature colors & visual style"
            value={dnaColors}
            onChange={(e) => setDnaColors(e.target.value)}
            className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
        </div>
        <label className="block text-xs">
          Reference and source notes
          <textarea
            value={dnaNotes}
            onChange={(e) => setDnaNotes(e.target.value)}
            maxLength={2000}
            rows={4}
            className="mt-1 w-full rounded-xl border border-border bg-background p-3 text-sm"
          />
        </label>
        <input
          placeholder="Visual style & creative direction notes"
          value={dnaStyle}
          onChange={(e) => setDnaStyle(e.target.value)}
          className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={!dnaBrand.trim() || dnaMut.isPending}
            onClick={() => dnaMut.mutate()}
            className="rounded-full border border-primary px-5 py-2 text-xs font-bold uppercase tracking-widest text-primary hover:bg-primary hover:text-primary-foreground"
          >
            {dnaMut.isPending ? "Saving…" : "Save Brand DNA"}
          </button>
        </div>
      </div>

      <BrandMaterialsPanel />
      {savedDna && <BrandKnowledgePanel />}
      <div id="business-discovery" className="scroll-mt-28">
        {savedDna ? (
          <BrandDiscoveryPanel key={savedDna.brand_name} dna={savedDna} />
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">
            Save your brand profile first to unlock personalised discovery.
          </p>
        )}
      </div>
      <CustomerBrandLibrary
        brands={brandsQuery.data ?? []}
        projects={projects}
        error={brandsQuery.error?.message}
        loading={brandsQuery.isPending}
      />
      <AccountProjectsSection
        projects={projects}
        brands={brandsQuery.data ?? []}
        savedDna={savedDna}
      />

      <CustomerSupportPanel />

      <div className="mt-12 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full border border-border px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] hover:border-primary"
        >
          Sign out
        </button>
        <Link
          to="/pricing"
          className="self-center text-sm text-muted-foreground hover:text-primary"
        >
          Compare plans
        </Link>
      </div>
    </section>
  );
}

function Account() {
  return <CustomerBusinessWorkspace settings={<AccountSettingsPanel />} />;
}
