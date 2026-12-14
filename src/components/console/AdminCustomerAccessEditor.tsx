import { AdminBusinessAssistantAccess } from "./AdminBusinessAssistantAccess";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  adjustAdminCustomerCreditsFn,
  getAdminCustomerFn,
  listAdminCustomersFn,
  saveCustomerAccessFn,
} from "@/lib/admin-settings.functions";
import {
  listAdminCustomerServiceEntitlementsFn,
  saveCustomerServiceEntitlementFn,
} from "@/lib/customer-service-entitlements.functions";
import { customerServiceKeys } from "@/domain/customer-service-entitlements";
import {
  AdminTextField,
  adminActionClass,
  adminFieldClass,
  planSlugs,
  readAdminEnum,
  readFormValue,
} from "./AdminSettingsFormUtils";

export function CustomerAccessEditor() {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: ["admin-customers", page],
    queryFn: async () =>
      listAdminCustomersFn({ headers: await getConsoleAuthHeaders(), data: { page } }),
  });
  const detail = useQuery({
    queryKey: ["admin-customer", selected],
    queryFn: async () =>
      getAdminCustomerFn({ headers: await getConsoleAuthHeaders(), data: { userId: selected } }),
    enabled: !!selected,
  });
  const serviceEntitlements = useQuery({
    queryKey: ["admin-customer-service-entitlements", selected],
    queryFn: async () =>
      listAdminCustomerServiceEntitlementsFn({
        headers: await getConsoleAuthHeaders(),
        data: { userId: selected },
      }),
    enabled: !!selected,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin-customer", selected] });
    void qc.invalidateQueries({ queryKey: ["admin-customer-service-entitlements", selected] });
  };
  const save = useMutation({
    mutationFn: async (f: FormData) =>
      saveCustomerAccessFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          userId: selected,
          planSlug: readAdminEnum(planSlugs, readFormValue(f, "plan"), "plan"),
          days: Number(readFormValue(f, "days")),
          reason: readFormValue(f, "reason"),
          revoke: readFormValue(f, "action") === "revoke",
        },
      }),
    onSuccess: refresh,
  });
  const serviceGrant = useMutation({
    mutationFn: async (form: FormData) => {
      const rawServiceKey = readFormValue(form, "serviceKey");
      const serviceKey = customerServiceKeys.find((key) => key === rawServiceKey);
      if (!serviceKey) throw new Error("Select a valid studio service");
      const periodUnit = readFormValue(form, "periodUnit");
      if (periodUnit !== "monthly" && periodUnit !== "lifetime")
        throw new Error("Select a valid allowance period");
      return saveCustomerServiceEntitlementFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          userId: selected,
          serviceKey,
          allowanceUnits: Number(readFormValue(form, "allowanceUnits")),
          periodUnit,
          days: Number(readFormValue(form, "days")),
          reason: readFormValue(form, "serviceReason"),
          revoke: readFormValue(form, "serviceAction") === "revoke",
        },
      });
    },
    onSuccess: refresh,
  });
  const [pending, setPending] = useState<{
    userId: string;
    requestId: string;
    delta: number;
    reason: string;
  } | null>(null);
  const credit = useMutation({
    mutationFn: async (input: {
      userId: string;
      requestId: string;
      delta: number;
      reason: string;
    }) => adjustAdminCustomerCreditsFn({ headers: await getConsoleAuthHeaders(), data: input }),
    onSuccess: () => {
      setPending(null);
      refresh();
    },
  });
  const d = detail.data;
  const busy = save.isPending || credit.isPending || serviceGrant.isPending || !!pending;
  return (
    <details className="rounded-xl border border-border p-3">
      <summary className="cursor-pointer font-semibold">Customers &amp; access</summary>
      <div className="mt-3 space-y-4">
        <p className="text-xs text-muted-foreground">
          Select an existing account to manage its real credits and time-limited plan access. Manual
          adjustments are not payments.
        </p>
        <label className="block text-xs">
          Filter email on this page
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className={adminFieldClass}
            placeholder="customer@example.com"
          />
        </label>
        {accounts.isPending && <p role="status">Loading accounts…</p>}
        {accounts.isError && (
          <p role="alert" className="text-destructive text-xs">
            {accounts.error.message}
          </p>
        )}
        <div className="max-h-64 overflow-y-auto space-y-1">
          {accounts.data?.customers
            .filter((c) => c.email.toLowerCase().includes(filter.toLowerCase()))
            .map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelected(c.id);
                  save.reset();
                  credit.reset();
                  serviceGrant.reset();
                }}
                className={`w-full rounded-lg border p-2 text-left text-sm ${selected === c.id ? "border-primary" : "border-border"}`}
              >
                {c.email}
              </button>
            ))}
        </div>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            disabled={page === 1 || busy}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-full border px-3 py-1 disabled:opacity-50"
          >
            Previous
          </button>
          <span>Page {page}</span>
          <button
            type="button"
            disabled={!accounts.data?.hasNext || busy}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-full border px-3 py-1 disabled:opacity-50"
          >
            Next
          </button>
        </div>
        {selected && detail.isPending && <p role="status">Loading customer…</p>}
        {detail.isError && (
          <p role="alert" className="text-destructive text-xs">
            {detail.error.message}
          </p>
        )}
        {d && (
          <div key={d.id} className="space-y-4 rounded-xl border border-border p-3">
            <h4 className="font-semibold break-all">{d.email}</h4>
            <AdminBusinessAssistantAccess key={d.id} userId={d.id} />
            <p className="text-sm">
              {d.brandName ?? "No brand profile"} · {d.projectCount} projects ·{" "}
              <strong>{d.credits} credits</strong>
            </p>
            <p className="text-xs">
              Plan preference: {d.preferredPlan ?? "None"} · Manual access:{" "}
              {d.accessPlan && d.expiresAt && now !== null && Date.parse(d.expiresAt) > now
                ? d.accessPlan + " until " + new Date(d.expiresAt).toLocaleDateString()
                : "No active premium grant"}
            </p>
            <form
              key={d.accessPlan + String(d.expiresAt)}
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(new FormData(e.currentTarget));
              }}
              className="space-y-3"
            >
              <fieldset disabled={busy} className="space-y-3 disabled:opacity-60">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs">
                    Plan
                    <select
                      name="plan"
                      defaultValue={d.accessPlan ?? "spark"}
                      className={adminFieldClass}
                    >
                      <option value="spark">Spark</option>
                      <option value="director">Director</option>
                      <option value="studio">Studio</option>
                    </select>
                  </label>
                  <AdminTextField
                    name="days"
                    label="Access duration in days (1–365)"
                    initial={30}
                    type="number"
                  />
                </div>
                <AdminTextField name="reason" label="Reason for access change" initial="" />
                <label className="text-xs">
                  Action
                  <select name="action" className={adminFieldClass}>
                    <option value="grant">Grant / update access</option>
                    <option value="revoke">Revoke premium access</option>
                  </select>
                </label>
                <button className={adminActionClass}>Save access change</button>
              </fieldset>
              {save.isSuccess && (
                <p role="status" className="text-primary text-sm">
                  Access updated.
                </p>
              )}
              {save.isError && (
                <p role="alert" className="text-destructive text-sm">
                  {save.error.message}
                </p>
              )}
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (pending) return;
                const f = new FormData(e.currentTarget);
                const delta = Number(readFormValue(f, "delta"));
                const reason = readFormValue(f, "reason");
                if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000 || !reason)
                  return;
                setPending({ userId: d.id, requestId: crypto.randomUUID(), delta, reason });
              }}
              className="space-y-3 border-t border-border pt-3"
            >
              <h5 className="font-semibold text-sm">Adjust credits</h5>
              <fieldset disabled={busy} className="space-y-2 disabled:opacity-60">
                <AdminTextField
                  name="delta"
                  label="Credits to add (negative to remove)"
                  type="number"
                  initial={10}
                />
                <AdminTextField name="reason" label="Reason for adjustment" initial="" />
                <button className={adminActionClass}>Review adjustment</button>
              </fieldset>
            </form>
            <section className="space-y-3 border-t border-border pt-3">
              <div>
                <h5 className="font-semibold text-sm">Individual studio entitlements</h5>
                <p className="text-xs text-muted-foreground">
                  Grant a studio independently of the customer's subscription. Monthly allowances
                  reset on the UTC calendar month; every grant has an expiry.
                </p>
              </div>
              {serviceEntitlements.isPending && (
                <p role="status" className="text-xs">
                  Loading service grants…
                </p>
              )}
              {serviceEntitlements.isError && (
                <p role="alert" className="text-xs text-destructive">
                  {serviceEntitlements.error.message}
                </p>
              )}
              {(serviceEntitlements.data ?? []).map((grant) => (
                <div
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-xs"
                >
                  <span>{grant.serviceKey.replaceAll("_", " ")}</span>
                  <span>
                    {grant.usedUnits}/{grant.allowanceUnits} used · {grant.periodUnit} ·{" "}
                    {grant.remainingUnits} remaining
                  </span>
                  <span>
                    Expires{" "}
                    {grant.expiresAt ? new Date(grant.expiresAt).toLocaleDateString() : "never"}
                  </span>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  serviceGrant.mutate(new FormData(e.currentTarget));
                }}
                className="space-y-2"
              >
                <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2 disabled:opacity-60">
                  <label className="text-xs">
                    Studio
                    <select
                      name="serviceKey"
                      defaultValue="cinema_studio"
                      className={adminFieldClass}
                    >
                      {customerServiceKeys.map((key) => (
                        <option key={key} value={key}>
                          {key.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs">
                    Allowance period
                    <select name="periodUnit" defaultValue="monthly" className={adminFieldClass}>
                      <option value="monthly">Monthly</option>
                      <option value="lifetime">Lifetime</option>
                    </select>
                  </label>
                  <AdminTextField
                    name="allowanceUnits"
                    label="Studio jobs allowed"
                    initial={3}
                    type="number"
                  />
                  <AdminTextField
                    name="days"
                    label="Grant duration in days"
                    initial={30}
                    type="number"
                  />
                  <div className="sm:col-span-2">
                    <AdminTextField
                      name="serviceReason"
                      label="Reason / agreement reference"
                      initial=""
                    />
                  </div>
                  <label className="text-xs sm:col-span-2">
                    Action
                    <select name="serviceAction" className={adminFieldClass}>
                      <option value="grant">Grant / update allowance</option>
                      <option value="revoke">Revoke manual allowance</option>
                    </select>
                  </label>
                  <button className={adminActionClass}>Save service entitlement</button>
                </fieldset>
                {serviceGrant.isError && (
                  <p role="alert" className="text-xs text-destructive">
                    {serviceGrant.error.message}
                  </p>
                )}
                {serviceGrant.isSuccess && (
                  <p role="status" className="text-xs text-primary">
                    Service entitlement updated.
                  </p>
                )}
              </form>
            </section>
            {pending && (
              <div className="rounded-lg border border-border p-3 space-y-2">
                <p className="text-sm">
                  Confirm {pending.delta > 0 ? "+" : ""}
                  {pending.delta} credits for {d.email}. Reason: {pending.reason}
                </p>
                <button
                  type="button"
                  className={adminActionClass}
                  disabled={credit.isPending}
                  onClick={() => credit.mutate(pending)}
                >
                  {credit.isPending
                    ? "Saving…"
                    : credit.isError
                      ? "Retry same request"
                      : "Confirm adjustment"}
                </button>
                <button
                  type="button"
                  disabled={credit.isPending || credit.isError}
                  className="ml-2 text-xs underline disabled:opacity-50"
                  onClick={() => setPending(null)}
                >
                  Cancel
                </button>
                {credit.isError && (
                  <>
                    <p role="alert" className="text-xs text-destructive">
                      {credit.error.message}
                    </p>
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={() => {
                        refresh();
                        setPending(null);
                        credit.reset();
                      }}
                    >
                      Stop retrying and refresh balance
                    </button>
                  </>
                )}
              </div>
            )}
            {credit.isSuccess && (
              <p role="status" className="text-sm text-primary">
                Adjustment confirmed. Balance: {credit.data.balance} credits.
              </p>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
