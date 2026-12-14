import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getCustomerBillingFn,
  startCustomerCheckoutFn,
  openCustomerBillingPortalFn,
  reconcileCustomerCheckoutFn,
} from "@/lib/customer-billing.functions";
function readPlanSlug(value: string): "spark" | "director" | "studio" {
  if (value === "spark" || value === "director" || value === "studio") return value;
  throw new Error("Selected plan is unavailable");
}
export function CustomerBillingPanel() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["customer-billing"],
    queryFn: async () => getCustomerBillingFn({ headers: await getConsoleAuthHeaders() }),
  });
  const [selected, setSelected] = useState("");
  const start = useMutation({
    mutationFn: async (input: { planSlug: "spark" | "director" | "studio"; revision: number }) =>
      startCustomerCheckoutFn({ headers: await getConsoleAuthHeaders(), data: input }),
    onSuccess: (r) => {
      window.location.assign(r.url);
    },
  });
  const manage = useMutation({
    mutationFn: async () => openCustomerBillingPortalFn({ headers: await getConsoleAuthHeaders() }),
    onSuccess: (r) => {
      window.location.assign(r.url);
    },
  });
  const reconcile = useMutation({
    mutationFn: async () => reconcileCustomerCheckoutFn({ headers: await getConsoleAuthHeaders() }),
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["customer-billing"] }),
        qc.invalidateQueries({ queryKey: ["customer-workspace-extras"] }),
      ]);
    },
  });
  const d = q.data,
    c = d?.contract;
  const blocked = !!c && !["expired", "canceled", "pending"].includes(c.status);
  const plan = d?.plans.find((p) => p.slug === selected);
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-5 space-y-3">
      <div className="flex justify-between gap-2">
        <h2 className="font-display text-2xl">Membership & billing</h2>
        <button type="button" className="text-xs underline" onClick={() => void q.refetch()}>
          Refresh status
        </button>
      </div>
      {q.isPending && <p>Loading billing…</p>}
      {q.isError && (
        <p role="alert" className="text-destructive text-sm">
          {q.error.message}
        </p>
      )}
      {d && (
        <>
          <p className="text-sm">
            Effective studio access: <strong>{d.accessPlan}</strong> · {Math.max(0, d.balance)}{" "}
            available credits
          </p>
          {c && (
            <div className="rounded-lg border border-border p-3 text-sm">
              <p>
                Subscription: {c.planSlug} · {c.status}
              </p>
              <p>
                ${(c.priceCents / 100).toFixed(2)}/month · {c.credits} credits per paid period
              </p>
              {c.paidThrough && <p>Paid through {new Date(c.paidThrough).toLocaleDateString()}</p>}
              {["pending", "awaiting_invoice"].includes(c.status) && (
                <button
                  type="button"
                  disabled={reconcile.isPending}
                  onClick={() => reconcile.mutate()}
                  className="block mt-2 underline text-primary"
                >
                  Reconcile saved checkout
                </button>
              )}
              {c.canManage && (
                <button
                  type="button"
                  disabled={manage.isPending}
                  className="mt-2 text-primary underline"
                  onClick={() => manage.mutate()}
                >
                  Manage payment method or cancel in Stripe
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            A saved preference is not a payment. Credits are added only after a verified paid
            invoice. Unused credits carry forward; access follows the paid period. Refunded payments
            reverse the corresponding share of granted credits and may require access review.
          </p>
          {!d.enabled ? (
            <p className="text-sm">
              Online membership checkout is not enabled by the administrator.
            </p>
          ) : (
            !blocked && (
              <>
                <div className="grid sm:grid-cols-3 gap-2">
                  {d.plans
                    .filter(
                      (p) =>
                        p.enabled &&
                        p.priceCents !== null &&
                        p.credits > 0 &&
                        (!c || c.status !== "pending" || p.slug === c.planSlug),
                    )
                    .map((p) => (
                      <button
                        type="button"
                        key={p.slug}
                        onClick={() => setSelected(p.slug)}
                        className={
                          "rounded-xl border p-3 text-left " +
                          (selected === p.slug ? "border-primary" : "border-border")
                        }
                      >
                        <strong>{p.name}</strong>
                        <p>${((p.priceCents ?? 0) / 100).toFixed(2)}/mo</p>
                        <p className="text-xs">{p.credits} credits / paid month</p>
                      </button>
                    ))}
                </div>
                {plan && (
                  <button
                    type="button"
                    disabled={start.isPending}
                    onClick={() =>
                      start.mutate({ planSlug: readPlanSlug(plan.slug), revision: plan.revision })
                    }
                    className="rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground"
                  >
                    Continue to secure subscription checkout
                  </button>
                )}
              </>
            )
          )}
          {d.balance < 0 && (
            <p role="alert" className="text-sm text-destructive">
              Credit ledger deficit: {-d.balance}. No new paid generation can run until the balance
              is restored. This is not an additional monetary charge.
            </p>
          )}
          {reconcile.isError && (
            <p role="alert" className="text-destructive text-sm">
              {reconcile.error.message}
            </p>
          )}
          {reconcile.data && (
            <p role="status" className="text-sm">
              {reconcile.data.status}
            </p>
          )}
          {d.invoices.length > 0 && (
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Recorded invoices and credits
              </summary>
              {d.invoices.map((i) => (
                <div key={i.id} className="mt-2 border-t border-border pt-2 text-xs">
                  <p>
                    {new Date(i.paidAt).toLocaleDateString()} · ${(i.amountCents / 100).toFixed(2)}{" "}
                    recorded
                  </p>
                  <p>
                    {i.credits} credits granted · {i.creditsReversed} reversed · $
                    {(i.refundedCents / 100).toFixed(2)} refunded
                  </p>
                </div>
              ))}
            </details>
          )}
          {start.isError && (
            <p role="alert" className="text-destructive text-sm">
              {start.error.message}
            </p>
          )}
          {manage.isError && (
            <p role="alert" className="text-destructive text-sm">
              {manage.error.message}
            </p>
          )}
        </>
      )}
    </section>
  );
}
