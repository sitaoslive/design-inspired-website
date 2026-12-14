import { useState } from "react";
import {
  getReferenceVisionAvailabilityFn,
  analyzeReferenceImageFn,
  setReferenceCreativeUsageFn,
  registerLegacyVisualProfileFn,
} from "@/lib/reference-vision.functions";
import { sampleVisualProfile } from "@/domain/visual-reference";
import { createClientOnlyFn } from "@tanstack/react-start";
const analyzeLocalImage = createClientOnlyFn(async (file: File) => {
  const image = await createImageBitmap(file);
  try {
    if (image.width > 20000 || image.height > 20000)
      throw new Error("Image dimensions exceed supported range");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 96 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Image sampling unavailable");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return sampleVisualProfile(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      image.width,
      image.height,
    );
  } finally {
    image.close();
  }
});
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { listBrandMaterialsFn, uploadBrandMaterialFn } from "@/lib/studios.functions";
export function BrandMaterialsPanel({ brandId }: { brandId?: string }) {
  const qc = useQueryClient();
  const key = ["brand-materials", brandId ?? "primary"];
  const data = brandId ? { brandId } : {};
  const [autoAnalyze, setAutoAnalyze] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const availability = useQuery({
    queryKey: ["reference-vision-availability"],
    queryFn: async () =>
      getReferenceVisionAvailabilityFn({ headers: await getConsoleAuthHeaders() }),
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
    ]);
  };
  const analyze = useMutation({
    mutationFn: async (referenceId: string) =>
      analyzeReferenceImageFn({
        headers: await getConsoleAuthHeaders(),
        data: { referenceId, expectedCredits: availability.data?.credits ?? 0 },
      }),
    onSettled: async () => {
      setConfirm(null);
      await refresh();
    },
  });
  const useReference = useMutation({
    mutationFn: async (input: { referenceId: string; enabled: boolean }) =>
      setReferenceCreativeUsageFn({ headers: await getConsoleAuthHeaders(), data: input }),
    onSettled: refresh,
  });
  const legacy = useMutation({
    mutationFn: async (file: { path: string; url: string; name: string }) => {
      const response = await fetch(file.url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error("File link expired. Refresh file links and try again.");
      const blob = await response.blob();
      if (!blob.size || blob.size > 5242880) throw new Error("Image must be up to 5 MB");
      const profile = await analyzeLocalImage(new File([blob], file.name, { type: blob.type }));
      return registerLegacyVisualProfileFn({
        headers: await getConsoleAuthHeaders(),
        data: { ...data, path: file.path, profile },
      });
    },
    onSuccess: refresh,
  });
  const query = useQuery({
    queryKey: key,
    queryFn: async () => listBrandMaterialsFn({ headers: await getConsoleAuthHeaders(), data }),
    staleTime: 0,
    refetchInterval: 240000,
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > 5 * 1024 * 1024 || !file.size) throw new Error("Choose a file up to 5 MB");
      const visualProfile = file.type.startsWith("image/")
        ? await analyzeLocalImage(file).catch(() => undefined)
        : undefined;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return uploadBrandMaterialFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          fileName: file.name,
          mimeType: file.type,
          base64Data: btoa(binary),
          ...data,
          ...(visualProfile ? { visualProfile } : {}),
        },
      });
    },
    onSuccess: async (r) => {
      await refresh();
      if (autoAnalyze && availability.data?.enabled && r.profileId) analyze.mutate(r.profileId);
    },
  });
  return (
    <section className="rounded-xl border border-border bg-background p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-sm">Brand materials</h3>
        <label className="cursor-pointer rounded-full border border-primary px-4 py-2 text-xs text-primary">
          {upload.isPending ? "Uploading…" : "Upload logo, image or PDF"}
          <input
            type="file"
            className="sr-only"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            disabled={upload.isPending || analyze.isPending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Private references up to 5 MB. Images are sampled in your browser for dimensions, prominent
        colors and brightness. These observations are suggestions, not verified brand identity.
      </p>
      {availability.data?.enabled ? (
        <label className="flex gap-2 items-start text-xs">
          <input
            type="checkbox"
            checked={autoAnalyze}
            onChange={(e) => setAutoAnalyze(e.target.checked)}
            disabled={upload.isPending || analyze.isPending}
          />
          Automatically interpret each new image with AI ({availability.data.credits} credits per
          image). The image will be sent to the configured AI gateway for analysis.
        </label>
      ) : (
        <p className="text-xs text-muted-foreground">
          AI interpretation requires studio administrator activation; local sampling remains
          available.
        </p>
      )}
      {query.isPending && (
        <p role="status" className="text-xs">
          Loading files…
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      {query.isSuccess && !query.data.length && (
        <p className="text-xs text-muted-foreground">No saved materials yet.</p>
      )}
      <div className="space-y-2">
        {query.data?.map((file, i) => (
          <div key={i} className="rounded-lg border border-border p-3">
            <a
              href={file.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block break-all text-sm text-primary underline"
            >
              {file.name}
            </a>
            {!file.profile && file.isImage && (
              <button
                type="button"
                disabled={legacy.isPending || upload.isPending}
                onClick={() => legacy.mutate(file)}
                className="block text-xs text-primary underline mt-2"
              >
                {legacy.isPending && legacy.variables?.path === file.path
                  ? "Sampling image…"
                  : "Analyze saved image · free"}
              </button>
            )}
            {file.profile && (
              <div className="mt-2 space-y-1">
                <p className="text-xs">
                  {file.profile.width} × {file.profile.height} · Brightness{" "}
                  {Math.round((file.profile.brightness * 100) / 255)}%
                </p>
                <div className="flex flex-wrap gap-2">
                  {file.profile.palette.map((color) => (
                    <span key={color} className="flex items-center gap-1 text-xs">
                      <span
                        className="inline-block size-5 rounded border border-border"
                        style={{ backgroundColor: color }}
                      />
                      {color}
                    </span>
                  ))}
                </div>
                {file.profile.semantic && (
                  <div className="rounded-lg border border-border p-2 text-xs space-y-1">
                    <p className="font-semibold">AI-suggested observations</p>
                    <p>
                      Visible subjects:{" "}
                      {file.profile.semantic.subjects.join(", ") || "Not identified"}
                    </p>
                    <p>Materials: {file.profile.semantic.materials.join(", ") || "Uncertain"}</p>
                    <p>Lighting: {file.profile.semantic.lighting}</p>
                    <p>Composition: {file.profile.semantic.composition}</p>
                    <p>Direction: {file.profile.semantic.creativeDirection}</p>
                    {file.profile.semantic.limitations.map((l, j) => (
                      <p key={j} className="text-muted-foreground">
                        {l}
                      </p>
                    ))}
                  </div>
                )}
                <label className="flex gap-2 items-center text-xs">
                  <input
                    type="checkbox"
                    checked={file.profile.useInContext}
                    disabled={useReference.isPending}
                    onChange={(e) =>
                      useReference.mutate({
                        referenceId: file.profile!.id,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  Use observations as a brand creative reference
                </label>
                {availability.data?.enabled && file.profile.analysisStatus === "not_started" && (
                  <>
                    <button
                      type="button"
                      disabled={analyze.isPending}
                      onClick={() => setConfirm(file.profile!.id)}
                      className="text-primary underline text-xs"
                    >
                      Interpret image with AI · {availability.data.credits} credits
                    </button>
                    {confirm === file.profile.id && (
                      <div className="space-y-1 text-xs">
                        <p>
                          Send this image to the configured AI gateway and reserve{" "}
                          {availability.data.credits} credits?
                        </p>
                        <button
                          type="button"
                          disabled={analyze.isPending}
                          onClick={() => analyze.mutate(file.profile!.id)}
                          className="underline text-primary"
                        >
                          Confirm analysis
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirm(null)}
                          className="ml-3 underline"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </>
                )}
                {file.profile.analysisStatus === "needs_review" && (
                  <p className="text-xs text-destructive">
                    AI interpretation needs support review. Your image is still saved.
                  </p>
                )}
                {file.profile.analysisStatus === "running" && (
                  <p className="text-xs">
                    AI interpretation submitted; refresh to check saved status.
                  </p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="text-xs underline"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        Refresh file links
      </button>
      {legacy.isError && (
        <p role="alert" className="text-xs text-destructive">
          {legacy.error.message}
        </p>
      )}
      {legacy.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Saved image profile recorded.
        </p>
      )}
      {analyze.isError && (
        <p role="alert" className="text-xs text-destructive">
          {analyze.error.message}
        </p>
      )}
      {analyze.isSuccess && (
        <p role="status" className="text-xs text-primary">
          AI observations saved.
        </p>
      )}
      {useReference.isError && (
        <p role="alert" className="text-xs text-destructive">
          {useReference.error.message}
        </p>
      )}
      {upload.isError && (
        <p role="alert" className="text-destructive text-xs">
          {upload.error.message}
        </p>
      )}
      {upload.isSuccess && (
        <p role="status" className="text-xs text-primary">
          {upload.data.note}
        </p>
      )}
    </section>
  );
}
