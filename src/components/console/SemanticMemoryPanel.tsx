import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { indexSemanticMemoryFn, semanticMemoryStatusFn } from "@/lib/semantic-memory.functions";

export function SemanticMemoryPanel() {
  const qc = useQueryClient();
  const key = ["semantic-memory-status"];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => semanticMemoryStatusFn({ headers: await getConsoleAuthHeaders() }),
  });
  const index = useMutation({
    mutationFn: async () => indexSemanticMemoryFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <section className="space-y-2 rounded-xl border border-border p-4">
      <h3 className="font-display text-xl">Intelligent business memory</h3>
      <p className="text-xs text-muted-foreground">
        Optional semantic search over approved business facts. The configured embedding provider
        processes redacted text and each request reserves budget. Ordinary ranked recall remains
        available.
      </p>
      <p className="text-xs">
        {q.data?.enabled
          ? String(q.data.indexed) + " indexed records (may include stale records awaiting refresh)"
          : "Semantic indexing not enabled"}
      </p>
      {q.data?.enabled && (
        <button
          type="button"
          disabled={index.isPending}
          onClick={() => index.mutate()}
          className="rounded-full border border-primary px-4 py-2 text-xs text-primary"
        >
          Index next changed business record
        </button>
      )}
      {index.data && (
        <p className="text-xs">
          {index.data.indexed ? "Record indexed" : "No changed record found"}
        </p>
      )}
      {(q.error || index.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(q.error || index.error)?.message}
        </p>
      )}
    </section>
  );
}
