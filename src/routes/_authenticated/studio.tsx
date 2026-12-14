/* oxlint-disable max-lines */
import { CreativeFeedbackPanel } from "@/components/studio/CreativeFeedbackPanel";
import { listCustomerBrandsFn } from "@/lib/customer-brands.functions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Coins, Download, Sparkles, Trash2 } from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  deleteCustomerAssetFn,
  getCustomerWorkspaceExtrasFn,
  pollStudioMediaJobFn,
  runCustomerStudioJobFn,
} from "@/lib/studios.functions";
import { listCustomerProjectsFn } from "@/lib/customer-projects.functions";
import { studios } from "@/lib/site-content";

import { getRecipesForStudio } from "@/domain/creative-recipes";
import { hasActiveStudioGrant, resolveStudioAccess } from "@/domain/customer-service-entitlements";
import { CinemaBiblePanel } from "@/components/studio/CinemaBiblePanel";

export const Route = createFileRoute("/_authenticated/studio")({
  validateSearch: z.object({
    name: z.string().optional(),
    projectId: z.string().uuid().optional(),
    prefillTitle: z.string().optional(),
    prefillPrompt: z.string().optional(),
    quality: z.enum(["FAST", "PRO", "CINEMA"]).optional(),
  }),
  component: InteractiveStudioPage,
  head: () => ({
    meta: [{ title: "Interactive Studio — Trinity AI" }, { name: "robots", content: "noindex" }],
  }),
});

function InteractiveStudioPage() {
  const {
    name,
    projectId: searchProjectId,
    prefillTitle,
    prefillPrompt,
    quality,
  } = Route.useSearch();
  const qc = useQueryClient();
  const initialStudio = studios.find((s) => s.name === name)?.name ?? studios[1].name;

  const [selectedStudio, setSelectedStudio] = useState(initialStudio);
  const [standaloneBrandId, setStandaloneBrandId] = useState("");
  const brandsQuery = useQuery({
    queryKey: ["customer-brands"],
    queryFn: async () => listCustomerBrandsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const [selectedProjectId, setSelectedProjectId] = useState(searchProjectId ?? "");
  const [qualityMode, setQualityMode] = useState<"FAST" | "PRO" | "CINEMA">(quality ?? "PRO");
  const [title, setTitle] = useState(prefillTitle ?? "");
  const [prompt, setPrompt] = useState(prefillPrompt ?? "");
  const [mediaStatus, setMediaStatus] = useState<{
    status: string;
    mediaUrl: string | null;
  } | null>(null);

  useEffect(() => {
    const matched = studios.find((s) => s.name === name)?.name;
    if (matched) setSelectedStudio(matched);
    if (searchProjectId !== undefined) setSelectedProjectId(searchProjectId);
    if (prefillTitle !== undefined) setTitle(prefillTitle);
    if (prefillPrompt !== undefined) setPrompt(prefillPrompt);
    if (quality !== undefined) setQualityMode(quality);
  }, [name, searchProjectId, prefillTitle, prefillPrompt, quality]);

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

  const runMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return runCustomerStudioJobFn({
        data: {
          studio: selectedStudio,
          expectedCredits: estCredits,
          title: title.trim() || `${selectedStudio} Deliverable`,
          prompt,
          qualityMode,
          ...(selectedProjectId
            ? { projectId: selectedProjectId }
            : standaloneBrandId
              ? { brandId: standaloneBrandId }
              : {}),
        },
        headers,
      });
    },
    onSuccess: async () => {
      setTitle("");
      setPrompt("");
      setMediaStatus(null);
      await qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] });
    },
  });

  const [recoveredMedia, setRecoveredMedia] = useState<{
    jobId: string;
    status: string;
    mediaUrl: string | null;
  } | null>(null);
  const recoverMut = useMutation({
    mutationFn: async (job: {
      provider: "ltx_studio" | "fal_ai";
      jobId: string;
      modelId: string;
    }) => ({
      jobId: job.jobId,
      ...(await pollStudioMediaJobFn({ data: job, headers: await getConsoleAuthHeaders() })),
    }),
    onSuccess: async (result) => {
      setRecoveredMedia(result);
      if (result.status === "completed")
        await qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] });
    },
  });
  const pollMut = useMutation({
    mutationFn: async (job: {
      provider: "ltx_studio" | "fal_ai";
      jobId: string;
      modelId: string;
    }) => {
      const headers = await getConsoleAuthHeaders();
      return pollStudioMediaJobFn({ data: job, headers });
    },
    onSuccess: async (res) => {
      setMediaStatus(res);
      if (res.status === "completed")
        await qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (assetId: string) => {
      const headers = await getConsoleAuthHeaders();
      return deleteCustomerAssetFn({ data: { assetId }, headers });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
  });

  function handleGenerate(e: FormEvent) {
    e.preventDefault();
    runMut.mutate();
  }

  const extras = extrasQuery.data;
  const project = projectsQuery.data?.projects.find((p) => p.id === selectedProjectId);
  const selectedBrand = selectedProjectId ? project?.brand_id : standaloneBrandId;
  const dna = selectedBrand
    ? brandsQuery.data?.find((b) => b.id === selectedBrand)
    : selectedProjectId &&
        project?.brand_name.trim().toLowerCase() !==
          extras?.brandDna?.brand_name.trim().toLowerCase()
      ? null
      : extras?.brandDna;
  const estCredits = extras?.studioPrices[selectedStudio] ?? 0;
  const studioMeta = studios.find((s) => s.name === selectedStudio);
  const studioRecipes = getRecipesForStudio(selectedStudio);
  const studioAccess = extras
    ? resolveStudioAccess(extras.entitlement, extras.serviceEntitlements, selectedStudio)
    : { allowed: false as const, source: "none" as const };
  const cinemaPlanAccess =
    !!extras &&
    extras.entitlement.deliveryModel !== "managed" &&
    extras.entitlement.allowedStudios.includes("Cinema Studio");
  const cinemaGrant = extras?.serviceEntitlements.find(
    (grant) => grant.serviceKey === "cinema_studio",
  );
  const cinemaAllowanceRemaining = cinemaPlanAccess ? null : (cinemaGrant?.remainingUnits ?? 0);
  const cinemaAccess = extras
    ? resolveStudioAccess(extras.entitlement, extras.serviceEntitlements, "Cinema Studio")
        .allowed || hasActiveStudioGrant(extras.serviceEntitlements, "Cinema Studio")
    : false;

  return (
    <section className="mx-auto max-w-6xl px-5 pb-28 pt-36 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">— Interactive Studio</p>
          <h1 className="mt-2 font-display text-5xl md:text-6xl">
            {selectedStudio} <span className="text-primary">Workspace</span>
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{studioMeta?.text}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/50 bg-card px-4 py-2 text-xs font-mono">
            <Coins className="size-3.5 text-primary" />
            Credits: <strong className="text-primary">{extras?.creditsBalance ?? "—"}</strong>
          </span>
          <Link
            to="/account"
            className="rounded-full border border-border px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-primary"
          >
            Back to Workspace
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {studios.map((s) => (
          <button
            key={s.name}
            type="button"
            onClick={() => setSelectedStudio(s.name)}
            className={`rounded-full border px-4 py-2 text-xs font-bold uppercase tracking-wider transition ${
              selectedStudio === s.name
                ? "border-primary bg-primary text-primary-foreground shadow-glow"
                : "border-border bg-card text-muted-foreground hover:border-primary hover:text-foreground"
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <form
          onSubmit={handleGenerate}
          className="rounded-2xl border border-border bg-card p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <p className="eyebrow">— Creative Brief</p>
            <span className="font-mono text-xs text-primary">
              Est. Cost: {estCredits} {estCredits === 1 ? "credit" : "credits"}
            </span>
          </div>

          <div className="rounded-xl border border-border bg-background px-4 py-3 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Trinity Brand DNA:</strong>{" "}
              {dna
                ? `${dna.brand_name} · Tone: ${dna.tone || "Default"}`
                : "Not configured yet — set your Brand DNA in Account for consistent outputs."}
            </span>
            {extras?.entitlement && (
              <span className="font-mono text-[10px] uppercase text-primary">
                Plan: {extras.entitlement.planSlug} · {extras.entitlement.deliveryModel}
              </span>
            )}
          </div>

          {(projectsQuery.data?.projects ?? []).length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="studio-project-select"
                className="text-xs font-mono text-muted-foreground"
              >
                Project:
              </label>
              <select
                id="studio-project-select"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs"
              >
                <option value="">Standalone Deliverable (No Project)</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.brand_name})
                  </option>
                ))}
              </select>
            </div>
          )}

          {!selectedProjectId && !!brandsQuery.data?.length && (
            <label className="block text-xs">
              Brand profile
              <select
                value={standaloneBrandId}
                onChange={(e) => setStandaloneBrandId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2"
              >
                <option value="">Primary Brand DNA</option>
                {brandsQuery.data.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.brand_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {brandsQuery.isError && (
            <p role="alert" className="text-xs text-destructive">
              Brand library unavailable.
            </p>
          )}
          {studioRecipes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] uppercase text-muted-foreground mr-1">
                Recipes:
              </span>
              {studioRecipes.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => {
                    setTitle(rec.title);
                    setPrompt(rec.prompt);
                    setQualityMode(rec.qualityMode);
                  }}
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-primary"
                >
                  {rec.title}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-muted-foreground">Quality Mode:</span>
            {(["FAST", "PRO", "CINEMA"] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={!extras?.entitlement.allowManualQualitySelection}
                onClick={() => setQualityMode(m)}
                className={`rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                  (extras?.entitlement.allowManualQualitySelection ? qualityMode : "PRO") === m
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <input
            placeholder="Deliverable title (e.g. Launch Reel Script v1)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm"
          />
          <textarea
            required
            rows={6}
            placeholder={`Describe what you want ${selectedStudio} to produce…`}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm"
          />

          {runMut.isError && <p className="text-sm text-destructive">{runMut.error.message}</p>}

          <button
            type="submit"
            disabled={
              runMut.isPending ||
              !extras ||
              estCredits <= 0 ||
              extras.creditsBalance < estCredits ||
              !studioAccess.allowed
            }
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-60"
          >
            <Sparkles className="size-4" />
            {runMut.isPending ? "Generating…" : `Generate (${estCredits} credits)`}
          </button>
          {!studioAccess.allowed && extras && (
            <p className="text-xs text-muted-foreground">
              This studio is not included in your plan or an active individual service allowance.
            </p>
          )}
        </form>

        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <p className="eyebrow">— Latest Output</p>
          {runMut.data ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-muted-foreground">
                <span>
                  Model: {runMut.data.model} · Credits used: {runMut.data.creditsUsed}
                </span>
                <span
                  className={
                    runMut.data.qualityPassed
                      ? "text-emerald-400 font-semibold"
                      : "text-primary font-semibold"
                  }
                >
                  Quality Gate: {runMut.data.qualityScore}/100
                </span>
              </div>
              <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 font-sans text-sm">
                {runMut.data.outputText}
              </pre>
              {runMut.data.externalJob && (
                <div className="rounded-xl border border-primary/40 bg-background p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-primary">
                      Async Provider Job ({runMut.data.externalJob.provider}):{" "}
                      {mediaStatus?.status ?? runMut.data.externalJob.status}
                    </span>
                    <button
                      type="button"
                      disabled={pollMut.isPending}
                      onClick={() => {
                        if (runMut.data?.externalJob) {
                          pollMut.mutate(runMut.data.externalJob);
                        }
                      }}
                      className="rounded-full border border-primary px-3 py-1 text-[11px] font-bold uppercase text-primary"
                    >
                      {pollMut.isPending ? "Checking…" : "Check Render Status"}
                    </button>
                  </div>
                  {mediaStatus?.mediaUrl && runMut.data.externalJob.provider === "fal_ai" && (
                    <img
                      src={mediaStatus.mediaUrl}
                      alt="Generated studio output"
                      className="max-h-64 rounded-lg border border-border object-contain"
                    />
                  )}
                  {mediaStatus?.mediaUrl && runMut.data.externalJob.provider === "ltx_studio" && (
                    <video
                      controls
                      src={mediaStatus.mediaUrl}
                      className="max-h-64 w-full rounded-lg border border-border"
                    />
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground mr-1">
                  Refine next pass:
                </span>
                {[
                  "More cinematic",
                  "More minimal",
                  "More luxurious",
                  "Keep product consistent",
                ].map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() =>
                      setPrompt((prev) =>
                        prev.trim()
                          ? `${prev.trim()} — Refinement: ${pill}`
                          : `Refine previous output: ${pill}`,
                      )
                    }
                    className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-primary"
                  >
                    {pill}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Submit a brief on the left to generate a production-ready deliverable grounded in your
              Trinity DNA.
            </p>
          )}
        </div>
      </div>

      {selectedStudio === "Cinema Studio" && cinemaAccess && (!selectedProjectId || !!project) && (
        <CinemaBiblePanel
          key={selectedBrand || "primary"}
          brandId={selectedBrand || undefined}
          serviceAllowanceRemaining={cinemaAllowanceRemaining}
        />
      )}

      {!!extras?.mediaJobs.length && (
        <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <h2 className="font-display text-2xl">Saved render jobs</h2>
          <p className="text-xs text-muted-foreground">
            Resume submitted renders after returning to your workspace. Completed media is stored
            privately in Trinity.
          </p>
          {extras.mediaJobs.map((job) => (
            <div
              key={`${job.provider}:${job.jobId}`}
              className="flex flex-wrap items-center gap-3 text-sm"
            >
              <span>
                {job.provider} · {job.modelId} · {job.status}
              </span>
              <button
                type="button"
                disabled={recoverMut.isPending}
                onClick={() => recoverMut.mutate(job)}
                className="rounded-full border border-border px-3 py-1 text-xs"
              >
                Check render
              </button>
              {recoveredMedia?.jobId === job.jobId && (
                <div className="w-full space-y-2 pt-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>{recoveredMedia.status}</span>
                    {recoveredMedia.mediaUrl && (
                      <a
                        href={recoveredMedia.mediaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline"
                      >
                        Open private output
                      </a>
                    )}
                  </div>
                  {recoveredMedia.mediaUrl && job.provider === "fal_ai" && (
                    <img
                      src={recoveredMedia.mediaUrl}
                      alt="Recovered studio output"
                      className="max-h-64 rounded-lg border border-border object-contain"
                    />
                  )}
                  {recoveredMedia.mediaUrl && job.provider === "ltx_studio" && (
                    <video
                      controls
                      src={recoveredMedia.mediaUrl}
                      className="max-h-64 w-full rounded-lg border border-border"
                    />
                  )}
                </div>
              )}
            </div>
          ))}
          {recoverMut.isError && (
            <p role="alert" className="text-sm text-destructive">
              {recoverMut.error.message}
            </p>
          )}
        </section>
      )}
      <div className="space-y-4">
        <p className="eyebrow">— Private Asset Library ({extras?.assets.length ?? 0})</p>
        <div className="grid gap-4 md:grid-cols-2">
          {(extras?.assets ?? []).map((asset) => (
            <article
              key={asset.id}
              className="rounded-2xl border border-border bg-card p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] text-primary">
                    {asset.studio} · {asset.asset_type.toUpperCase()}
                  </p>
                  <h2 className="font-display text-2xl">{asset.title}</h2>
                </div>
                <div className="flex gap-2">
                  {(asset.content_text || asset.mediaUrl) && (
                    <button
                      type="button"
                      aria-label="Download asset"
                      onClick={() => {
                        if (asset.mediaUrl) {
                          const a = document.createElement("a");
                          a.href = asset.mediaUrl;
                          a.download = asset.title.toLowerCase().replace(/\s+/g, "-");
                          a.rel = "noopener noreferrer";
                          a.click();
                          return;
                        }
                        const blob = new Blob([asset.content_text ?? ""], { type: "text/plain" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${asset.title.toLowerCase().replace(/\s+/g, "-")}.txt`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="rounded-full border border-border p-2 hover:border-primary"
                    >
                      <Download className="size-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Delete asset"
                    onClick={() => deleteMut.mutate(asset.id)}
                    className="rounded-full border border-border p-2 text-muted-foreground hover:border-destructive hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
              {asset.mediaUrl && asset.asset_type === "image" && (
                <img
                  src={asset.mediaUrl}
                  alt={asset.title}
                  loading="lazy"
                  className="max-h-72 w-full rounded-xl border border-border object-contain"
                />
              )}
              {asset.mediaUrl && asset.asset_type === "video" && (
                <video
                  controls
                  preload="metadata"
                  src={asset.mediaUrl}
                  className="max-h-80 w-full rounded-xl border border-border"
                />
              )}
              {asset.mediaUrl && asset.asset_type === "audio" && (
                <audio controls preload="metadata" src={asset.mediaUrl} className="w-full" />
              )}
              {asset.mediaUrl && asset.asset_type === "model_3d" && (
                <a
                  href={asset.mediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline text-xs"
                >
                  Open 3D asset
                </a>
              )}
              <CreativeFeedbackPanel key={asset.id + ":" + asset.reviewRevision} asset={asset} />
              {asset.content_text && (
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-sans text-xs text-muted-foreground">
                  {asset.content_text}
                </pre>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
