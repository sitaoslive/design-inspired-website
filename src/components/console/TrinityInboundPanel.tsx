import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getInboundSalesFn,
  reviewInboundSalesFn,
  promoteInboundSalesFn,
  listInboundSalesOptionsFn,
  linkInboundDealFn,
} from "@/lib/trinity-inbound.functions";

const promotionSchema = z.object({
  company: z.string().trim().min(1),
  domain: z.string().trim().min(1),
  segment: z.enum(["ecommerce", "local_premium", "launch_startup", "agency", "saas"]),
  offer: z.string().min(1),
});
type Promotion = z.infer<typeof promotionSchema>;
export function TrinityInboundPanel() {
  const qc = useQueryClient();
  const [formError, setFormError] = useState("");
  const query = useQuery({
    queryKey: ["trinity-inbound"],
    queryFn: async () => getInboundSalesFn({ headers: await getConsoleAuthHeaders() }),
    refetchInterval: 30000,
  });
  const options = useQuery({
    queryKey: ["trinity-inbound-options"],
    queryFn: async () => listInboundSalesOptionsFn({ headers: await getConsoleAuthHeaders() }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["trinity-inbound"] });
  const review = useMutation({
    mutationFn: async (data: { id: string; note: string }) =>
      reviewInboundSalesFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  const promote = useMutation({
    mutationFn: async (data: Promotion & { id: string }) =>
      promoteInboundSalesFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      await refresh();
      await qc.invalidateQueries({ queryKey: ["console-header"] });
    },
  });
  const link = useMutation({
    mutationFn: async (data: { id: string; dealId: string }) =>
      linkInboundDealFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-3 rounded-xl border border-primary/40 bg-background p-4">
      <div className="flex justify-between gap-3">
        <h3 className="font-display text-xl">Website enquiries</h3>
        <Link to="/console/pipeline" className="text-xs text-primary">
          Open sales pipeline →
        </Link>
      </div>
      <p className="text-xs text-muted-foreground">
        New requests are saved and assigned to Sales. Verify the company and select its relevant
        service to move it into the existing proposal and checkout pipeline. No automatic message is
        sent.
      </p>
      {query.isPending && <p role="status">Loading enquiries…</p>}
      {(query.error || options.error || review.error || promote.error || link.error) && (
        <p role="alert" className="text-xs text-destructive">
          {(query.error || options.error || review.error || promote.error || link.error)?.message}
        </p>
      )}
      {formError && (
        <p role="alert" className="text-xs text-destructive">
          {formError}
        </p>
      )}
      {query.data?.length === 0 && <p className="text-sm">No enquiries yet.</p>}
      {query.data?.map((item) => (
        <details key={item.id} className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {item.support_inquiries.name} · {item.topic} ·{" "}
            {item.prospect_id ? "In sales" : item.status}
          </summary>
          <p className="mt-2 text-xs">{item.support_inquiries.email}</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">
            {item.support_inquiries.message}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Source: {item.attribution["utm_source"] ?? "Not supplied"} · Campaign:{" "}
            {item.attribution["utm_campaign"] ?? "Not supplied"}
          </p>
          {item.owner_note && <p className="mt-2 text-xs">{item.owner_note}</p>}
          {item.status === "new" && (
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
                className="rounded-full border border-primary px-4 py-2 text-xs text-primary"
              >
                Save review
              </button>
            </form>
          )}
          {!item.prospect_id && (
            <form
              className="mt-3 grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = promotionSchema.safeParse(
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
                if (!parsed.success) {
                  setFormError("Confirm the company, domain, customer type and service.");
                  return;
                }
                setFormError("");
                promote.mutate({ ...parsed.data, id: item.id });
              }}
            >
              <label className="text-xs">
                Verified business name
                <input
                  name="company"
                  required
                  className="mt-1 block w-full rounded border bg-card p-2"
                />
              </label>
              <label className="text-xs">
                Verified domain (no https://)
                <input
                  name="domain"
                  required
                  placeholder="example.com"
                  className="mt-1 block w-full rounded border bg-card p-2"
                />
              </label>
              <label className="text-xs">
                Customer type
                <select name="segment" className="mt-1 block w-full rounded border bg-card p-2">
                  <option value="ecommerce">E-commerce</option>
                  <option value="local_premium">Local business</option>
                  <option value="launch_startup">Startup</option>
                  <option value="agency">Agency</option>
                  <option value="saas">SaaS</option>
                </select>
              </label>
              <label className="text-xs">
                Relevant active offer
                <select
                  name="offer"
                  required
                  className="mt-1 block w-full rounded border bg-card p-2"
                >
                  <option value="">Select offer</option>
                  {options.data?.offers.map((o) => (
                    <option value={o.code} key={o.code}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex gap-2 text-xs sm:col-span-2">
                <input type="checkbox" required /> I verified the company and that this customer
                requested a response.
              </label>
              <button
                type="submit"
                disabled={promote.isPending}
                className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
              >
                Move to sales
              </button>
            </form>
          )}
          {item.prospect_id && !item.deal_id && (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const value = new FormData(e.currentTarget).get("deal");
                if (typeof value === "string" && value) link.mutate({ id: item.id, dealId: value });
              }}
            >
              <label className="text-xs">
                Link resulting deal for attribution
                <select name="deal" required className="mt-1 block rounded border bg-card p-2">
                  <option value="">Select resulting deal</option>
                  {options.data?.deals
                    .filter((d) => d.prospect_id === item.prospect_id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.offer_code} · {d.stage}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={link.isPending}
                className="rounded-full border border-primary px-3 py-2 text-xs text-primary"
              >
                Link verified deal
              </button>
            </form>
          )}
          {item.deal_id && <p className="mt-2 text-xs text-primary">Deal attribution linked.</p>}
        </details>
      ))}
    </section>
  );
}
