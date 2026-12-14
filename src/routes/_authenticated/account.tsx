import { CustomerBrandLibrary } from "@/components/studio/CustomerBrandLibrary";
import { listCustomerBrandsFn } from "@/lib/customer-brands.functions";
import { buildDiscovery } from "@/domain/adaptive-onboarding";
import { BrandDiscoveryPanel } from "@/components/studio/BrandDiscoveryPanel";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Circle, Clock, Coins, ExternalLink, Plus, Sparkles, Trash2 } from "lucide-react";
import { CtaLink } from "@/components/site/ui";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice, mySelectionQuery, plansQuery, savePlanSelection } from "@/lib/plans";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  createCustomerProjectFn,
  deleteCustomerProjectFn,
  listCustomerProjectsFn,
  updateCustomerStudioProgressFn,
} from "@/lib/customer-projects.functions";
import {
  extractBrandDnaFromWebsiteFn,
  getCustomerWorkspaceExtrasFn,
  saveBrandDnaFn,
  uploadBrandMaterialFn,
} from "@/lib/studios.functions";
import { studios } from "@/lib/site-content";
import type { StudioStageStatus } from "@/lib/customer-projects.server";
import { CustomerSupportPanel } from "@/components/studio/CustomerSupportPanel";
import { UniversalCreateCard } from "@/components/studio/UniversalCreateCard";
import { buildCustomerNotifications } from "@/domain/service-catalogue";

export const Route = createFileRoute("/_authenticated/account")({
  component: Account,
  head: () => ({ meta: [{ title: "Your studio workspace — Trinity AI" }, { name: "robots", content: "noindex" }] }),
});

function nextStageStatus(current: StudioStageStatus): StudioStageStatus {
  if (current === "not_started") return "in_progress";
  if (current === "in_progress") return "completed";
  return "not_started";
}

function Account() {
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

  const brandsQuery=useQuery({queryKey:["customer-brands"],queryFn:async()=>listCustomerBrandsFn({headers:await getConsoleAuthHeaders()})});
  const [projectBrandId,setProjectBrandId]=useState("");
  const [showNew, setShowNew] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [title, setTitle] = useState("");
  const [brandName, setBrandName] = useState("");
  const [bestFitStudio, setBestFitStudio] = useState<string>(studios[0].name);
  const [goals, setGoals] = useState("");

  const [dnaBrand, setDnaBrand] = useState("");
  const [dnaAudience, setDnaAudience] = useState("");
  const [dnaTone, setDnaTone] = useState("");
  const [dnaColors, setDnaColors] = useState("");
  const [dnaStyle, setDnaStyle] = useState("");
  const [dnaWebsiteUrl, setDnaWebsiteUrl] = useState("");
  const [dnaSavedMsg, setDnaSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    const dna = extrasQuery.data?.brandDna;
    if (dna) {
      setDnaBrand(dna.brand_name);
      setDnaAudience(dna.audience);
      setDnaTone(dna.tone);
      setDnaColors(dna.colors);
      setDnaStyle(dna.visual_style);
    }
  }, [extrasQuery.data?.brandDna]);

  useEffect(() => {
    const raw = sessionStorage.getItem("trinity_pending_plan");
    if (!raw) return;
    sessionStorage.removeItem("trinity_pending_plan");
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && "title" in parsed && "brandName" in parsed && "bestFitStudio" in parsed) {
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
          references_notes: "",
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
        data: { websiteUrl: dnaWebsiteUrl.trim() },
        headers,
      });
    },
    onSuccess: (res) => {
      setDnaBrand(res.brand_name);
      setDnaAudience(res.audience);
      setDnaTone(res.tone);
      setDnaColors(res.colors);
      setDnaStyle(res.visual_style);
      setDnaSavedMsg(
        res.sourceStatus === "fetched"
          ? `Extracted from website (${res.industry}) — review and click Save Brand DNA.`
          : `Inferred from domain (${res.industry}) — review and click Save Brand DNA.`,
      );
    },
    onError: (err) => setDnaSavedMsg(err.message),
  });

  const uploadMaterialMut = useMutation({
    mutationFn: async (file: File) => {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      const headers = await getConsoleAuthHeaders();
      return uploadBrandMaterialFn({
        data: {
          fileName: file.name,
          mimeType: file.type,
          base64Data: btoa(binary),
        },
        headers,
      });
    },
    onSuccess: (res) => setDnaSavedMsg(res.note),
    onError: (err) => setDnaSavedMsg(err.message),
  });

  const save = useMutation({
    mutationFn: savePlanSelection,
    onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: ["plan-selection"] }), qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] })]); },
  });

  const createProj = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return createCustomerProjectFn({
        data: {
          title,
          brandName,
          ...(projectBrandId?{brandId:projectBrandId}:{}),
          bestFitStudio,
          goals,
          recommendedStudios: [bestFitStudio, "AI Creative Director", "Campaign Studio"],
        },
        headers,
      });
    },
    onSuccess: async () => {
      setShowNew(false);
      setTitle("");
      setBrandName("");
      setProjectBrandId("");
      setGoals("");
      await qc.invalidateQueries({ queryKey: ["customer-projects"] });
    },
  });

  const progressMut = useMutation({
    mutationFn: async (input: { projectId: string; studioName: string; status: StudioStageStatus }) => {
      const headers = await getConsoleAuthHeaders();
      return updateCustomerStudioProgressFn({ data: input, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-projects"] }),
  });

  const deleteMut = useMutation({
    mutationFn: async (projectId: string) => {
      const headers = await getConsoleAuthHeaders();
      return deleteCustomerProjectFn({ data: { projectId }, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-projects"] }),
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createProj.mutate();
  }

  const current = plans.data?.find((p) => p.slug === mine.data?.plan_slug);
  const projects = projectsQuery.data?.projects ?? [];
  const savedDna = extrasQuery.data?.brandDna;
  const discoveryReady = !!savedDna?.discovery && buildDiscovery(savedDna.discovery.industry,savedDna.discovery.answers).ready;
  const nextAction = !savedDna ? {href:"#brand-profile",label:"Set up my brand",detail:"Tell us your brand name and audience."} : !discoveryReady ? {href:"#business-discovery",label:"Personalise my business",detail:"Answer a few questions about your business and goals."} : !projects.length ? {href:"#creative-projects",label:"Start my first project",detail:"Keep your creative briefs and assets organised in one place."} : {href:"#create",label:"Create something new",detail:"Describe what you need and Trinity will prepare your brief."};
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
          <span>{formatPrice(current.monthly_price_cents)} / month · preference saved; payment status not verified</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-card px-3 py-1 font-mono text-xs text-primary">
            <Coins className="size-3.5" /> {extrasQuery.data?.creditsBalance ?? 0} credits
          </span>
          <Link
            to="/studio"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-primary-foreground"
          >
            <Sparkles className="size-3.5" /> Open Interactive Studios
          </Link>
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-primary/40 bg-card p-6 space-y-4">
        <p className="eyebrow">— Your next step</p>
        <h2 className="font-display text-3xl">{savedDna ? `Create for ${savedDna.brand_name}` : "Welcome to your creative workspace"}</h2>
        {extrasQuery.isPending || projectsQuery.isPending ? <p role="status">Loading your workspace…</p> : extrasQuery.isError || projectsQuery.isError ? <p role="alert" className="text-destructive text-sm">Could not load your workspace. <button type="button" onClick={()=>{void extrasQuery.refetch();void projectsQuery.refetch();}} className="underline">Retry</button></p> : <><p className="text-sm text-muted-foreground">{nextAction.detail}</p><a href={nextAction.href} className="inline-flex rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground">{nextAction.label}</a><div className="grid gap-2 sm:grid-cols-4">{[{label:"Brand profile",href:"#brand-profile",done:!!savedDna},{label:"Business discovery",href:"#business-discovery",done:discoveryReady},{label:"Projects",href:"#creative-projects",done:projects.length>0},{label:"Create",href:"#create",done:!!extrasQuery.data?.assets.length}].map(step=><a key={step.href} href={step.href} className="rounded-xl border border-border px-3 py-2 text-xs flex items-center gap-2">{step.done?<CheckCircle2 className="size-4 text-primary"/>:<Circle className="size-4"/>}{step.label}</a>)}</div></>}
      </section>
      <details className="mt-6 rounded-xl border border-border p-4"><summary className="cursor-pointer text-sm font-semibold">Plan preferences and pricing</summary>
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
              <Link to={n.to} className="font-bold uppercase tracking-wider text-primary hover:underline">
                {n.actionLabel}
              </Link>
            </div>
          ))}
        </div>
      )}

      <div id="create" className="scroll-mt-28"><UniversalCreateCard key={savedDna?.discovery?.industry ?? "general"} brandIndustryHint={savedDna?.discovery?.industry || dnaStyle || dnaAudience} /></div>


      {/* Trinity Brand DNA */}
      <div id="brand-profile" className="scroll-mt-28 mt-16 rounded-2xl border border-border bg-card p-6 space-y-4">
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
            placeholder="Method A: Enter your website URL (https://...) to auto-extract Brand DNA"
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
            {extractDnaMut.isPending ? "Extracting…" : "Auto-Fill from Website"}
          </button>
        </div>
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
          <label className="cursor-pointer rounded-full border border-border px-4 py-2 text-xs text-muted-foreground hover:border-primary hover:text-primary">
            {uploadMaterialMut.isPending
              ? "Uploading…"
              : "Method C: Upload Logo / Brand PDF (≤5MB)"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadMaterialMut.mutate(file);
              }}
            />
          </label>
        </div>
      </div>

      <div id="business-discovery" className="scroll-mt-28">{savedDna ? <BrandDiscoveryPanel key={savedDna.brand_name} dna={savedDna} /> : <p className="mt-6 text-sm text-muted-foreground">Save your brand profile first to unlock personalised discovery.</p>}</div>
      <CustomerBrandLibrary brands={brandsQuery.data??[]} projects={projects} error={brandsQuery.error?.message} loading={brandsQuery.isPending}/>
      {/* Customer Project Plans & Studio Progress */}
      <div id="creative-projects" className="scroll-mt-28 mt-20 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">— Your creative workspace</p>
            <h2 className="mt-2 font-display text-4xl">Project Plans & Studio Progress</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              placeholder="Filter projects…"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-full border border-border bg-card px-4 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => { setShowNew((v) => !v); if (!brandName && savedDna) setBrandName(savedDna.brand_name); }}
              className="inline-flex items-center gap-1.5 rounded-full border border-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-primary hover:bg-primary hover:text-primary-foreground"
            >
              <Plus className="size-3.5" /> New Project
            </button>
            <CtaLink to="/start">AI Project Planner</CtaLink>
          </div>
        </div>

        {showNew && (
          <form
            onSubmit={handleCreate}
            className="grid gap-3 rounded-2xl border border-primary/50 bg-card p-6 md:grid-cols-2"
          >
            <input
              required
              placeholder="Project title (e.g. Summer Launch Film)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <input
              required
              placeholder="Brand name"
              readOnly={!!projectBrandId}
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <label className="text-xs">Saved brand profile<select value={projectBrandId} onChange={e=>{const id=e.target.value;setProjectBrandId(id);setBrandName(brandsQuery.data?.find(b=>b.id===id)?.brand_name??savedDna?.brand_name??"");}} className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm"><option value="">Primary brand / custom name</option>{(brandsQuery.data??[]).map(b=><option key={b.id} value={b.id}>{b.brand_name}</option>)}</select></label>
            <select
              value={bestFitStudio}
              onChange={(e) => setBestFitStudio(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            >
              {studios.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Project goals"
              value={goals}
              onChange={(e) => setGoals(e.target.value)}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
            />
            <div className="flex gap-2 md:col-span-2">
              <button
                type="submit"
                disabled={createProj.isPending}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-widest text-primary-foreground"
              >
                {createProj.isPending ? "Creating…" : "Create Project"}
              </button>
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="rounded-full border border-border px-4 py-2 text-xs"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {projects.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center">
            <p className="font-display text-2xl">No saved project plans yet.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Use the AI Project Planner to generate a tailored plan, or click New Project above to
              track your studio progress.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {projects
              .filter((proj) => {
                const q = projectFilter.trim().toLowerCase();
                if (!q) return true;
                return (
                  proj.title.toLowerCase().includes(q) ||
                  proj.brand_name.toLowerCase().includes(q) ||
                  proj.best_fit_studio.toLowerCase().includes(q)
                );
              })
              .map((proj) => {
              const entries = Object.entries(proj.studio_progress);
              const completed = entries.filter(([, st]) => st === "completed").length;
              const pct = entries.length > 0 ? Math.round((completed / entries.length) * 100) : 0;

              return (
                <article key={proj.id} className="rounded-2xl border border-border bg-card p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="eyebrow">
                        {proj.brand_name} · Lead Studio: {proj.best_fit_studio}
                      </p>
                      <h3 className="mt-1 font-display text-3xl">{proj.title}</h3>
                      {proj.goals && (
                        <p className="mt-1 text-sm text-muted-foreground">{proj.goals}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-primary">{pct}% complete</span>
                      <button
                        type="button"
                        aria-label="Delete project"
                        onClick={() => deleteMut.mutate(proj.id)}
                        className="rounded-full border border-border p-2 text-muted-foreground hover:border-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    {entries.map(([studioName, status]) => (
                      <div
                        key={studioName}
                        className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            progressMut.mutate({
                              projectId: proj.id,
                              studioName,
                              status: nextStageStatus(status),
                            })
                          }
                          className="flex flex-1 items-center justify-between gap-2 text-left transition hover:text-primary"
                        >
                          <span className="font-medium">{studioName}</span>
                          <span className="inline-flex items-center gap-1 capitalize text-muted-foreground">
                            {status === "completed" ? (
                              <CheckCircle2 className="size-3.5 text-primary" />
                            ) : status === "in_progress" ? (
                              <Clock className="size-3.5 text-primary" />
                            ) : (
                              <Circle className="size-3.5" />
                            )}
                            {status.replace("_", " ")}
                          </span>
                        </button>
                        <Link
                          to="/studio"
                          search={{ name: studioName, projectId: proj.id }}
                          aria-label={`Open ${studioName}`}
                          className="ml-2 text-muted-foreground hover:text-primary"
                        >
                          <ExternalLink className="size-3.5" />
                        </Link>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <CustomerSupportPanel />

      <div className="mt-12 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full border border-border px-7 py-3.5 text-xs font-bold uppercase tracking-[0.2em] hover:border-primary"
        >
          Sign out
        </button>
        <Link to="/pricing" className="self-center text-sm text-muted-foreground hover:text-primary">
          Compare plans
        </Link>
      </div>
    </section>
  );
}
