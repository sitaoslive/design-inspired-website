import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";

// Original media filenames are preserved by scripts/import-legacy-ad-media.mjs.
// Do not enable this experience until all original files have been imported and verified.
export const legacyAdMediaReady = import.meta.env["VITE_TRINITY_AD_MEDIA_READY"] === "true";
const root = "/trinity-ad/";
const examples = [
  {
    name: "Everyday Coffee",
    before: "comparison/coffee-before-dark.webp",
    after: "comparison/coffee-outdoor-after-launch.webp",
    idea: "Coffee paste that goes anywhere. Add to water and stir.",
  },
  {
    name: "Pure Honey",
    before: "comparison/honey-before-dark.webp",
    after: "comparison/honey-spoons-after-launch.webp",
    idea: "Individual honey spoons for drinks. No sticky jars.",
  },
  {
    name: "Olive Oil",
    before: "comparison/oil-before-dark.webp",
    after: "cases/trinity-botanical.webp",
    idea: "A sculptural, reusable bottle with botanical refills.",
  },
] as const;
const projects = [
  ["NOIRE Coffee", "trinity-coffee"],
  ["Frenchy Store", "frenchy-store"],
  ["The Beauty Face", "beauty-face"],
  ["Trinity Hotel", "trinity-hotel"],
  ["Trinity Food", "trinity-food"],
] as const;

export function LegacyAdExperiences() {
  const [exampleIndex, setExampleIndex] = useState(0);
  const [position, setPosition] = useState(50);
  const [projectIndex, setProjectIndex] = useState(0);
  if (!legacyAdMediaReady) return null;
  const example = examples[exampleIndex] ?? examples[0];
  const project = projects[projectIndex] ?? projects[0];

  return (
    <>
      <section id="proof" className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <p className="eyebrow">Ordinary → WOW</p>
        <h2 className="mt-5 font-display text-4xl md:text-6xl">
          Same product. <span className="text-primary">A completely different story.</span>
        </h2>
        <div className="mx-auto mt-10 max-w-[820px]">
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-secondary">
            <img
              src={root + example.after}
              alt={example.name + " — reinvented concept"}
              className="absolute inset-0 size-full object-contain"
              loading="lazy"
            />
            <img
              src={root + example.before}
              alt={example.name + " — everyday product"}
              className="absolute inset-0 size-full object-contain"
              style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
              loading="lazy"
            />
            <div
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary"
              style={{ left: position + "%" }}
            />
            <span className="absolute left-4 top-4 rounded-full bg-black/75 px-3 py-2 text-xs text-white">
              Before
            </span>
            <span className="absolute right-4 top-4 rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground">
              After
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={position}
            onChange={(event) => setPosition(Number(event.currentTarget.value))}
            aria-label="Before and after comparison"
            className="mt-4 w-full accent-primary"
          />
          <div className="mt-5 flex flex-wrap gap-2">
            {examples.map((item, index) => (
              <button
                key={item.name}
                type="button"
                aria-pressed={index === exampleIndex}
                onClick={() => {
                  setExampleIndex(index);
                  setPosition(50);
                }}
                className="rounded-full border border-border px-4 py-2 text-sm aria-pressed:border-primary aria-pressed:text-primary"
              >
                {item.name}
              </button>
            ))}
          </div>
          <p className="mt-5 text-lg">{example.idea}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            AI-generated concept illustrations, not client results.
          </p>
          <Link to="/contact" className="mt-6 inline-flex items-center gap-2 text-primary">
            Get your free WOW preview <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>
      <section id="featured-work" className="bg-secondary px-5 py-24 md:py-32">
        <div className="mx-auto max-w-7xl">
          <p className="eyebrow">Digital experiences / Selected work</p>
          <h2 className="mt-5 font-display text-4xl md:text-6xl">
            Websites that make a statement.
          </h2>
          <video
            key={project[1]}
            src={root + "work/" + project[1] + ".mp4"}
            poster={root + "work/" + project[1] + ".webp"}
            className="mt-10 aspect-video w-full rounded-2xl bg-black object-contain"
            controls
            playsInline
            preload="none"
            aria-label={project[0] + " website preview"}
          />
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <h3 className="font-display text-3xl">{project[0]}</h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Previous website"
                className="rounded-full border border-border p-3 hover:border-primary"
                onClick={() =>
                  setProjectIndex((index) => (index + projects.length - 1) % projects.length)
                }
              >
                <ArrowLeft className="size-5" />
              </button>
              <span className="text-sm tabular-nums">
                {projectIndex + 1} / {projects.length}
              </span>
              <button
                type="button"
                aria-label="Next website"
                className="rounded-full border border-border p-3 hover:border-primary"
                onClick={() => setProjectIndex((index) => (index + 1) % projects.length)}
              >
                <ArrowRight className="size-5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
