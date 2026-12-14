import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getInboundSalesFn, reviewInboundSalesFn } from "@/lib/trinity-inbound.functions";

export function TrinityInboundPanel() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["trinity-inbound"],
    queryFn: async () => getInboundSalesFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
  });
  const review = useMutation({
    mutationFn: async (data: { id: string; note: string }) =>
      reviewInboundSalesFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["trinity-inbound"] }),
  });
  return (
    <section className="space-y-3 rounded-xl border border-primary/40 bg-background p-4">
      <h3 className="font-display text-xl">Website enquiries</h3>
      <p className="text-xs text-muted-foreground">
        New inbound requests are recorded and assigned to Sales. Review the request and save the
        next action. No automatic message is sent.
      </p>
      {query.isPending && <p role="status">Loading enquiries…</p>}
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      {query.data?.length === 0 && <p className="text-sm">No new enquiries.</p>}
      {query.data?.map((item) => (
        <details key={item.id} className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {item.support_inquiries.name} · {item.topic}
          </summary>
          <p className="mt-2 text-xs">{item.support_inquiries.email}</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">
            {item.support_inquiries.message}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Source:{" "}
            {typeof item.attribution["utm_source"] === "string"
              ? item.attribution["utm_source"]
              : "Not supplied"}{" "}
            · Campaign:{" "}
            {typeof item.attribution["utm_campaign"] === "string"
              ? item.attribution["utm_campaign"]
              : "Not supplied"}
          </p>
          <form
            className="mt-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const note = new FormData(e.currentTarget).get("note");
              if (typeof note === "string") review.mutate({ id: item.id, note });
            }}
          >
            <label className="block text-xs">
              Next action
              <textarea
                required
                name="note"
                maxLength={2000}
                className="mt-1 block w-full rounded-lg border border-border bg-card p-2"
              />
            </label>
            <button
              type="submit"
              disabled={review.isPending}
              className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
            >
              Save review
            </button>
          </form>
        </details>
      ))}
      {review.isError && (
        <p role="alert" className="text-xs text-destructive">
          {review.error.message}
        </p>
      )}
    </section>
  );
}
