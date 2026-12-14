import { SocialBatchPanel } from "./SocialBatchPanel";
import { SocialVideoAssemblyPanel } from "./SocialVideoAssemblyPanel";
import { SocialMotionPanel } from "./SocialMotionPanel";
import { SocialImageRenderPanel } from "./SocialImageRenderPanel";
import { makeRenderManifest } from "@/domain/social-render";
import { SocialCarouselComposer } from "./SocialCarouselComposer";
import { socialPackageSchema, SOCIAL_FORMATS } from "@/domain/social-production";

const formatName = (value: string) => value.replaceAll("_", " ");
const time = (ms: number) => (ms / 1000).toFixed(1) + "s";

export function SocialProductionPreview({
  text,
  approvedAsset,
}: {
  text: string;
  approvedAsset?: { id: string; revision: number; imageCredits: number; videoCredits: number };
}) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  const parsed = socialPackageSchema.safeParse(value);
  if (!parsed.success)
    return (
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 text-sm">
        {text}
      </pre>
    );
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Production specifications · Not rendered or published
      </p>
      {parsed.data.assets.map((asset, index) => {
        const spec = SOCIAL_FORMATS[asset.format];
        return (
          <article
            key={index}
            className="space-y-4 rounded-xl border border-border bg-background p-4"
          >
            <header className="space-y-2">
              <p className="text-xs uppercase tracking-wider text-primary">
                {formatName(asset.format)} · {spec.width} × {spec.height} · {asset.funnel}
              </p>
              <h3 className="text-lg font-semibold">{asset.concept}</h3>
              <p className="text-sm">{asset.buyerDesire}</p>
              <p className="text-xs text-muted-foreground">
                {asset.audience} · {asset.offer} ({asset.offerStatus})
              </p>
            </header>
            <div className="rounded-lg border border-primary/40 p-3">
              <p className="text-xs font-semibold uppercase text-primary">
                Selected scroll-stopper
              </p>
              <p className="mt-1 text-xl font-bold">{asset.hooks[asset.selectedHook]?.onScreen}</p>
              <p className="mt-1 text-sm">{asset.hooks[asset.selectedHook]?.firstVisual}</p>
            </div>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">
                All hook candidates
              </summary>
              {asset.hooks.map((h, i) => (
                <div key={i} className="mt-2 text-sm">
                  <strong>
                    {formatName(h.mechanism)}: {h.onScreen}
                  </strong>
                  <p>{h.spoken}</p>
                  <p className="text-muted-foreground">{h.payoff}</p>
                </div>
              ))}
            </details>
            {asset.format === "instagram_carousel" ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {asset.slides.map((s) => (
                  <div key={s.number} className="rounded-lg border border-border p-3">
                    <p className="text-xs uppercase text-primary">
                      Slide {s.number} · {s.role}
                    </p>
                    <h4 className="mt-2 font-bold">{s.headline}</h4>
                    <p className="text-sm">{s.supportingCopy}</p>
                    <details className="mt-2 text-xs">
                      <summary className="cursor-pointer">Visual production</summary>
                      <p>{s.visualPrompt}</p>
                      <p>{s.layout}</p>
                      <p>{s.altText}</p>
                    </details>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {asset.scenes.map((s) => (
                  <div key={s.number} className="rounded-lg border border-border p-3">
                    <p className="text-xs uppercase text-primary">
                      {time(s.startMs)} – {time(s.endMs)} · {s.role}
                    </p>
                    <h4 className="mt-2 font-bold">{s.overlay || s.role}</h4>
                    <p className="text-sm">{s.action}</p>
                    <p className="text-sm text-muted-foreground">{s.voiceover}</p>
                    <details className="mt-2 space-y-1 text-xs">
                      <summary className="cursor-pointer">
                        Frames, camera & render direction
                      </summary>
                      <p>Start: {s.startFrame}</p>
                      <p>End: {s.endFrame}</p>
                      <p>Camera: {s.camera}</p>
                      <p>Lighting: {s.lighting}</p>
                      <p>Prompt: {s.renderPrompt}</p>
                      <p>Exclude: {s.negativePrompt}</p>
                      <p>Audio: {s.sound}</p>
                      <p>Transition: {s.transition}</p>
                    </details>
                  </div>
                ))}
              </div>
            )}
            <div className="rounded-lg border border-border p-3 text-sm space-y-1">
              <p className="font-semibold">{asset.cta.copy}</p>
              <p>
                Destination: {asset.cta.destination} ({asset.cta.destinationStatus})
              </p>
              <p>Measure: {asset.cta.successMetric}</p>
              <p>Experiment: {asset.experiment.hypothesis}</p>
            </div>
            <button
              type="button"
              className="rounded-lg border border-primary px-3 py-2 text-sm"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(makeRenderManifest(asset), null, 2)], {
                    type: "application/json",
                  }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "trinity-" + asset.format + "-production.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Export production manifest
            </button>
            {approvedAsset && (
              <SocialBatchPanel
                asset={asset}
                assetId={approvedAsset.id}
                revision={approvedAsset.revision}
                assetIndex={index}
                imageCredits={approvedAsset.imageCredits}
                videoCredits={approvedAsset.videoCredits}
              />
            )}
            {approvedAsset && (
              <SocialImageRenderPanel
                asset={asset}
                assetId={approvedAsset.id}
                revision={approvedAsset.revision}
                index={index}
                credits={approvedAsset.imageCredits}
              />
            )}
            {approvedAsset && asset.format !== "instagram_carousel" && (
              <SocialMotionPanel
                asset={asset}
                assetId={approvedAsset.id}
                revision={approvedAsset.revision}
                index={index}
                credits={approvedAsset.videoCredits}
              />
            )}
            {approvedAsset && asset.format !== "instagram_carousel" && (
              <SocialVideoAssemblyPanel
                key={approvedAsset.id + ":" + approvedAsset.revision + ":" + index}
                scenes={asset.scenes}
              />
            )}
            {asset.format === "instagram_carousel" && <SocialCarouselComposer asset={asset} />}
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">
                Caption & full production contract
              </summary>
              <p className="whitespace-pre-wrap py-2">{asset.caption}</p>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-xs">
                {JSON.stringify(asset, null, 2)}
              </pre>
            </details>
          </article>
        );
      })}
    </div>
  );
}
