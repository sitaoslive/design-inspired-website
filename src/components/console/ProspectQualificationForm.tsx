import { useMutation, useQueryClient } from "@tanstack/react-query";
import { readFormValue } from "./AdminSettingsFormUtils";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { qualifyProspectFn, type getProspectDetailFn } from "@/lib/console.functions";

type Detail = NonNullable<Awaited<ReturnType<typeof getProspectDetailFn>>>;

export function ProspectQualificationForm({ detail }: { detail: Detail }) {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (input: {
      prospectId: string;
      offerCode: string;
      designScore: number;
      opportunityScore: number;
      rationale: string;
    }) => qualifyProspectFn({ data: input, headers: await getConsoleAuthHeaders() }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["console-prospect-detail"] }),
        qc.invalidateQueries({ queryKey: ["console-prospects"] }),
      ]);
    },
  });
  return (detail.prospect.status !== "do_not_contact" &&
                detail.prospect.status !== "disqualified" && (
                  <form
                    className="space-y-2 rounded-xl border border-border p-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      mutation.mutate({
                        prospectId: String(detail.prospect.id),
                        offerCode: readFormValue(form, "offerCode"),
                        designScore: Number(form.get("designScore")),
                        opportunityScore: Number(form.get("opportunityScore")),
                        rationale: readFormValue(form, "rationale"),
                      });
                    }}
                  >
                    <label className="block text-xs font-semibold">
                      Profitable offer
                      <select
                        name="offerCode"
                        required
                        className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                      >
                        {detail.offers
                          .filter((offer) => offer.profitable)
                          .map((offer) => (
                            <option key={offer.code} value={offer.code}>
                              {offer.name} · ${(offer.priceUsdCents / 100).toFixed(0)}
                            </option>
                          ))}
                      </select>
                    </label>
                    {detail.offers.filter((offer) => offer.profitable).length === 0 && (
                      <p className="text-xs text-destructive">
                        No active profitable offer matches this segment. Update the offer catalogue
                        first.
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-xs font-semibold">
                        Design / brand opportunity
                        <select
                          name="designScore"
                          defaultValue="3"
                          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          {[1, 2, 3, 4, 5].map((value) => (
                            <option key={value} value={value}>
                              {value}/5
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-semibold">
                        Commercial opportunity
                        <select
                          name="opportunityScore"
                          defaultValue="3"
                          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-xs"
                        >
                          {[1, 2, 3, 4, 5].map((value) => (
                            <option key={value} value={value}>
                              {value}/5
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <textarea
                      name="rationale"
                      required
                      minLength={10}
                      maxLength={2000}
                      rows={3}
                      placeholder="Explain the public evidence, fit, visible opportunity and why this offer makes commercial sense."
                      className="w-full rounded-lg border border-border bg-background p-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={
                        mutation.isPending ||
                        detail.offers.every((offer) => !offer.profitable) ||
                        !detail.channels.some((channel) => channel.kind === "email")
                      }
                      className="rounded-full bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
                    >
                      {mutation.isPending ? "Scoring…" : "Save owner qualification"}
                    </button>
                    {!detail.channels.some((channel) => channel.kind === "email") && (
                      <p className="text-[10px] text-muted-foreground">
                        Add a published business email with its evidence source before
                        qualification.
                      </p>
                    )}
                    {mutation.isError && (
                      <p role="alert" className="text-xs text-destructive">
                        {mutation.error.message}
                      </p>
                    )}
                    {mutation.isSuccess && (
                      <p role="status" className="text-xs text-primary">
                        Score saved: {mutation.data.total}/15 · {mutation.data.status}
                      </p>
                    )}
                  </form>
                ));
}
