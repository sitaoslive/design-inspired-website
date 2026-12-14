import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listProjectDeliverablesFn,
  stageProjectDeliverableFn,
  publishProjectDeliverablesFn,
} from "@/lib/project-delivery.functions";
export function ProjectDeliveryPanel({ projectId, scope }: { projectId: string; scope: string[] }) {
  const qc = useQueryClient();
  const key = ["project-delivery", projectId];
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      listProjectDeliverablesFn({ headers: await getConsoleAuthHeaders(), data: { projectId } }),
  });
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState(false);
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      qc.invalidateQueries({ queryKey: ["console-pipeline"] }),
      qc.invalidateQueries({ queryKey: ["project-intake", projectId] }),
    ]);
  };
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !title.trim()) throw new Error("Choose a deliverable and a file");
      if (file.size > 5242880 || !file.size) throw new Error("Choose a file up to 5 MB");
      const mime = file.type;
      if (
        mime !== "image/png" &&
        mime !== "image/jpeg" &&
        mime !== "image/webp" &&
        mime !== "application/pdf" &&
        mime !== "video/mp4"
      )
        throw new Error("Choose a PNG, JPEG, WebP, PDF or MP4");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      return stageProjectDeliverableFn({
        headers: await getConsoleAuthHeaders(),
        data: { projectId, title, mime, base64: btoa(binary) },
      });
    },
    onSuccess: async () => {
      setFile(null);
      setConfirm(false);
      await refresh();
    },
  });
  const publish = useMutation({
    mutationFn: async () =>
      publishProjectDeliverablesFn({ headers: await getConsoleAuthHeaders(), data: { projectId } }),
    onSuccess: async () => {
      setConfirm(false);
      await refresh();
    },
  });
  const files = query.data?.files ?? [];
  const editable = ["in_production", "revision"].includes(query.data?.status ?? "");
  const missing = scope.filter((s) => !files.some((f) => f.title === s));
  return (
    <section className="border-t border-border pt-3 space-y-3">
      <h4 className="font-semibold text-sm">Production & delivery</h4>
      <p className="text-muted-foreground">
        Save private drafts, then release them together for client review. Uploading the same title
        creates a new version.
      </p>
      {query.isPending && <p role="status">Loading deliverables…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
      )}
      {scope.length > 0 && (
        <div className="space-y-1">
          {scope.map((s, i) => (
            <p key={i}>
              {missing.includes(s) ? "Awaiting file: " : "File recorded: "}
              {s}
            </p>
          ))}
        </div>
      )}
      {files.map((f) => (
        <div key={f.id} className="rounded-lg border border-border p-2">
          <p className="font-semibold">
            {f.title} · v{f.version}
          </p>
          <p>{f.status.replaceAll("_", " ")}</p>
          {f.url && (
            <a
              href={f.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary"
            >
              Open file
            </a>
          )}
        </div>
      ))}
      {editable && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              upload.mutate();
            }}
            className="space-y-2"
          >
            <label className="block">
              Deliverable title
              {scope.length ? (
                <select
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background p-2"
                >
                  <option value="">Choose agreed deliverable</option>
                  {scope.map((s, i) => (
                    <option key={i} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  required
                  maxLength={300}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background p-2"
                />
              )}
            </label>
            <label className="block">
              File (up to 5 MB)
              <input
                key={file === null ? "empty" : "selected"}
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf,video/mp4"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full mt-1"
              />
            </label>
            {file && <p>{file.name}</p>}
            <button
              disabled={!file || !title.trim() || upload.isPending || publish.isPending}
              className="rounded-full border border-primary px-3 py-2 text-primary disabled:opacity-50"
            >
              {upload.isPending ? "Uploading…" : "Save private draft"}
            </button>
          </form>
          {files.some((f) => f.status === "draft") && (
            <div>
              <button
                type="button"
                disabled={missing.length > 0 || upload.isPending || publish.isPending}
                onClick={() => setConfirm((v) => !v)}
                className="rounded-full bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
              >
                Release for client review
              </button>
              {confirm && (
                <div className="mt-2 space-y-2">
                  <p>The latest draft versions will become visible in the private portal.</p>
                  <button
                    type="button"
                    disabled={publish.isPending || upload.isPending}
                    onClick={() => publish.mutate()}
                    className="underline text-primary"
                  >
                    Confirm release
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirm(false)}
                    className="ml-3 underline"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {upload.isSuccess && (
        <p role="status" className="text-primary">
          Draft saved privately.
        </p>
      )}
      {publish.isSuccess && (
        <p role="status" className="text-primary">
          Released for client review.
        </p>
      )}
      {upload.isError && (
        <p role="alert" className="text-destructive">
          {upload.error.message}
        </p>
      )}
      {publish.isError && (
        <p role="alert" className="text-destructive">
          {publish.error.message}
        </p>
      )}
      <button type="button" onClick={() => void query.refetch()} className="underline">
        Refresh file links
      </button>
    </section>
  );
}
