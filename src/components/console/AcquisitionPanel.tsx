import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { acquisitionColumns, parseAcquisitionPaste } from "@/domain/acquisition";
import {
  importAcquisitionFn,
  queueAcquisitionFn,
  listAcquisitionFn,
  uploadAcquisitionDemoFn,
} from "@/lib/acquisition.functions";
type Batch = { requestId: string; rows: ReturnType<typeof parseAcquisitionPaste> };
export function AcquisitionPanel() {
  const qc = useQueryClient(),
    [raw, setRaw] = useState(""),
    [batch, setBatch] = useState<Batch | null>(null),
    [problem, setProblem] = useState(""),
    [demoId, setDemoId] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [score, setScore] = useState(0.8);
  const query = useQuery({
    queryKey: ["acquisition"],
    queryFn: async () => listAcquisitionFn({ headers: await getConsoleAuthHeaders() }),
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["acquisition"] }),
      qc.invalidateQueries({ queryKey: ["console-prospects"] }),
      qc.invalidateQueries({ queryKey: ["console-queue"] }),
      qc.invalidateQueries({ queryKey: ["console-brain-goals"] }),
    ]);
  };
  const importMut = useMutation({
    mutationFn: async (data: Batch) =>
      importAcquisitionFn({ headers: await getConsoleAuthHeaders(), data }),
    onSuccess: async () => {
      setBatch(null);
      setRaw("");
      await refresh();
    },
  });
  const queue = useMutation({
    mutationFn: async () => queueAcquisitionFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !demoId || file.size > 5242880 || !file.size)
        throw new Error("Choose a demo and file up to 5 MB");
      const mime = file.type;
      if (
        mime !== "image/png" &&
        mime !== "image/jpeg" &&
        mime !== "image/webp" &&
        mime !== "video/mp4"
      )
        throw new Error("Unsupported file");
      let binary = "";
      for (const b of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(b);
      return uploadAcquisitionDemoFn({
        headers: await getConsoleAuthHeaders(),
        data: { demoId, mime, base64: btoa(binary), score },
      });
    },
    onSuccess: async () => {
      setFile(null);
      setDemoId("");
      await refresh();
    },
  });
  const field = "w-full rounded-lg border border-border bg-background p-2 text-xs";
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <h2 className="font-display text-xl">Acquisition workspace</h2>
      <p className="text-sm text-muted-foreground">
        Import reviewed, sourced business leads from a spreadsheet or research export. Trinity
        deduplicates, respects suppressions, checks offer economics and queues eligible creative
        concepts. No emails or paid research are triggered.
      </p>
      {query.isError && (
        <p role="alert" className="text-destructive text-xs">
          {query.error.message}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          1 · Import sourced prospects (up to 50)
        </summary>
        <p className="mt-2 text-xs">
          Copy the header below into a spreadsheet. Add public business contact and evidence URLs.
          Design and opportunity scores (1–5) are your reviewed assessment; higher means a stronger
          need and opportunity. Fit is calculated from active offer economics. No missing evidence
          is invented.
        </p>
        <textarea readOnly rows={2} value={acquisitionColumns.join("\t")} className={field} />
        <p className="text-xs">
          Active service codes:{" "}
          {query.data?.offers
            .map(
              (o) =>
                o.code + " (" + (o.profitable ? "cost recorded" : "cost/margin needs review") + ")",
            )
            .join(", ")}
        </p>
        <textarea
          rows={6}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setBatch(null);
            setProblem("");
          }}
          disabled={importMut.isPending}
          placeholder="Paste tab-separated rows with header, or a JSON array"
          className={field}
        />
        <button
          type="button"
          disabled={!raw.trim() || importMut.isPending}
          className="rounded-full border border-primary px-3 py-2 text-xs"
          onClick={() => {
            try {
              setBatch({ requestId: crypto.randomUUID(), rows: parseAcquisitionPaste(raw) });
              setProblem("");
            } catch (e) {
              setProblem(e instanceof Error ? e.message : "Invalid import");
            }
          }}
        >
          Preview import
        </button>
        {batch && (
          <div className="mt-2 space-y-1">
            <p className="text-xs">Review {batch.rows.length} records</p>
            {batch.rows.map((r, i) => (
              <p key={i} className="text-xs">
                {r.company} · {r.domain} · {r.offerCode}
              </p>
            ))}
            <button
              disabled={importMut.isPending}
              type="button"
              onClick={() => importMut.mutate(batch)}
              className="rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground"
            >
              Confirm reviewed source evidence & import
            </button>
          </div>
        )}
        {problem && (
          <p role="alert" className="text-destructive text-xs">
            {problem}
          </p>
        )}
        {importMut.isError && (
          <p role="alert" className="text-destructive text-xs">
            {importMut.error.message}
          </p>
        )}
        {importMut.data && (
          <p role="status" className="text-xs">
            {importMut.data.added} imported · {importMut.data.qualified} qualified ·{" "}
            {importMut.data.skipped} duplicates or suppressed
          </p>
        )}
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          2 · Prepare qualified demo work
        </summary>
        <p className="text-xs my-2">
          Prioritizes evidence-backed leads within the workspace daily demo quota and creates saved
          specialist tasks.
        </p>
        <button
          type="button"
          disabled={queue.isPending || query.isError}
          onClick={() => queue.mutate()}
          className="rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground"
        >
          Prepare next demo batch
        </button>
        {queue.data && (
          <p role="status" className="text-xs">
            {queue.data.queuedCount} demo tasks prepared
          </p>
        )}
        {queue.isError && (
          <p role="alert" className="text-destructive text-xs">
            {queue.error.message}
          </p>
        )}
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          3 · Attach reviewed creative concept
        </summary>
        <p className="text-xs my-2">
          Choose the real reviewed PNG, JPEG, WebP or MP4 (up to 5 MB). The quality score is your
          assessment, not an AI certification. Saved concepts become eligible for the existing
          commercial draft planner.
        </p>
        <select value={demoId} onChange={(e) => setDemoId(e.target.value)} className={field}>
          <option value="">Select queued demo</option>
          {query.data?.demos.map((d) => (
            <option key={d.id} value={d.id}>
              {d.company}
            </option>
          ))}
        </select>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,video/mp4"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block text-xs my-2"
        />
        <label className="text-xs">
          Reviewed quality{" "}
          <select
            value={score}
            onChange={(e) => setScore(Number(e.target.value))}
            className={field}
          >
            {[0.8, 0.85, 0.9, 0.95, 1].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!demoId || !file || upload.isPending}
          onClick={() => {
            if (window.confirm("Confirm the actual concept is suitable for private review?"))
              upload.mutate();
          }}
          className="rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground"
        >
          Save reviewed demo
        </button>
        {upload.isError && (
          <p role="alert" className="text-destructive text-xs">
            {upload.error.message}
          </p>
        )}
        {upload.isSuccess && (
          <p role="status" className="text-xs">
            Reviewed demo saved.
          </p>
        )}
      </details>
    </section>
  );
}
