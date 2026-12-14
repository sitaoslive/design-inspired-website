import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import {
  INDUSTRY_TEMPLATES,
  matchIndustryTemplate,
  routeUniversalCreativeRequest,
} from "@/domain/industry-templates";

export function UniversalCreateCard({
  brandIndustryHint,
}: {
  brandIndustryHint?: string | undefined;
}) {
  const navigate = useNavigate();
  const [requestText, setRequestText] = useState("");
  const [selectedIndustryId, setSelectedIndustryId] = useState(
    () => matchIndustryTemplate(brandIndustryHint ?? "").id,
  );

  const activeIndustry =
    INDUSTRY_TEMPLATES.find((t) => t.id === selectedIndustryId) ??
    matchIndustryTemplate("restaurants");
  const previewRoute = requestText.trim() ? routeUniversalCreativeRequest(requestText) : null;

  function launchStudio(params: {
    studio: string;
    title: string;
    prompt: string;
    quality: "FAST" | "PRO" | "CINEMA";
  }) {
    void navigate({
      to: "/studio",
      search: {
        name: params.studio,
        prefillTitle: params.title,
        prefillPrompt: params.prompt,
        quality: params.quality,
      },
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!requestText.trim()) return;
    const routed = routeUniversalCreativeRequest(requestText);
    launchStudio({
      studio: routed.studio,
      title: routed.title,
      prompt: requestText.trim(),
      quality: routed.qualityMode,
    });
  }

  return (
    <div className="mt-10 rounded-2xl border border-primary/40 bg-card p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Trinity Create · Step 1 of 2</p>
          <h2 className="mt-1 font-display text-3xl">
            What would you like to <span className="text-primary">create today?</span>
          </h2>
        </div>
        <select
          aria-label="Select industry template"
          value={selectedIndustryId}
          onChange={(e) => setSelectedIndustryId(e.target.value)}
          className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
        >
          {INDUSTRY_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              Industry: {t.label}
            </option>
          ))}
        </select>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            placeholder='e.g. "Create a luxury commercial for my restaurant" or "Build a website for my hotel"'
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            className="flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm"
          />
          <button
            type="submit"
            disabled={!requestText.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-glow hover:bg-primary-glow disabled:opacity-50"
          >
            <Sparkles className="size-4" />
            Route &amp; Prepare
          </button>
        </div>
        {previewRoute && (
          <p className="font-mono text-[11px] text-primary">
            NEXUS Auto-Route → {previewRoute.studio} ({previewRoute.qualityMode} mode):{" "}
            {previewRoute.reason}
          </p>
        )}
      </form>

      <div className="space-y-2">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Recommended for {activeIndustry.label}
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          {activeIndustry.recommendations.slice(0, 3).map((rec) => (
            <button
              key={rec.title}
              type="button"
              onClick={() =>
                launchStudio({
                  studio: rec.studio,
                  title: rec.title,
                  prompt: rec.promptTemplate,
                  quality: rec.studio === "Cinema Studio" ? "CINEMA" : "PRO",
                })
              }
              className="group rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary"
            >
              <p className="font-mono text-[10px] uppercase text-primary">{rec.studio}</p>
              <p className="mt-1 font-display text-xl flex items-center justify-between gap-2">
                {rec.title}
                <ArrowRight className="size-3.5 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
              </p>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                {rec.promptTemplate}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
