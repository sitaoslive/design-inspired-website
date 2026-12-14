import { ServiceRecipeEditor } from "./ServiceRecipeEditor";
import { CustomerAccessEditor } from "./AdminCustomerAccessEditor";
import {
  AdminTextField as TextField,
  adminActionClass as action,
  adminFieldClass as field,
  parseUsdToCents as cents,
  planSlugs,
  readAdminEnum as readEnum,
  readFormValue as value,
} from "./AdminSettingsFormUtils";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getAdminSettingsFn,
  saveAdminOfferFn,
  saveAdminPlanFn,
  saveAdminWorkspaceFn,
  saveStudioCreditPriceFn,
} from "@/lib/admin-settings.functions";

type Settings = Awaited<ReturnType<typeof getAdminSettingsFn>>;
type Offer = Settings["offers"][number];
type Plan = Settings["plans"][number];
const serviceSegments = ["ecommerce", "local_premium", "launch_startup", "any"] as const;
const billingTerms = ["one_time", "monthly"] as const;
const deliveryModels = ["self_service", "managed", "hybrid"] as const;
const studioNames = [
  "Cinema Studio",
  "Image Studio",
  "Website Studio",
  "Campaign Studio",
  "Social Studio",
  "Sound Lab",
  "3D Studio",
  "AI Creative Director",
  "Creative Director",
] as const;
type AllowedStudio = (typeof studioNames)[number];
function isAllowedStudio(v: FormDataEntryValue): v is AllowedStudio {
  return typeof v === "string" && studioNames.some((studio) => studio === v);
}
function OfferEditor({
  offer,
  enabled,
  onSaved,
}: {
  offer?: Offer;
  enabled: boolean;
  onSaved: () => void;
}) {
  const [workflow, setWorkflow] = useState(offer?.workflow ?? []);
  const save = useMutation({
    mutationFn: async (f: FormData) =>
      saveAdminOfferFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          revision: offer?.revision ?? 0,
          code: offer?.code ?? value(f, "code"),
          name: value(f, "name"),
          segment: readEnum(serviceSegments, value(f, "segment"), "customer type"),
          priceCents: cents(value(f, "price")),
          costCents: value(f, "cost") ? cents(value(f, "cost")) : null,
          billing: readEnum(billingTerms, value(f, "billing"), "billing term"),
          deliveryDays: value(f, "days") ? Number(value(f, "days")) : null,
          revisions: Number(value(f, "revisions")),
          stripePriceId: value(f, "stripe"),
          active: f.has("active"),
          create: !offer,
          description: value(f, "description"),
          deliverables: value(f, "deliverables")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          intakeRequirements: value(f, "intake")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          workflow,
        },
      }),
    onSuccess: onSaved,
  });
  return (
    <details className="rounded-xl border border-border bg-background p-3">
      <summary className="cursor-pointer font-medium text-sm">
        {offer
          ? offer.name +
            " · $" +
            (offer.priceCents / 100).toFixed(2) +
            (offer.active ? "" : " · Inactive")
          : "＋ Create a service"}
      </summary>
      <form
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
        className="mt-3 space-y-3"
      >
        <fieldset
          disabled={!enabled || save.isPending}
          className="grid gap-3 sm:grid-cols-2 disabled:opacity-70"
        >
          {!offer && (
            <TextField
              name="code"
              label="Unique service code (lowercase, underscores)"
              initial=""
            />
          )}
          <TextField name="name" label="Service name" initial={offer?.name ?? ""} />
          <TextField
            name="price"
            label="Price (USD)"
            initial={offer ? (offer.priceCents / 100).toFixed(2) : ""}
          />
          <TextField
            name="cost"
            label="Estimated delivery cost (USD; blank if unknown)"
            initial={offer?.costCents == null ? "" : (offer.costCents / 100).toFixed(2)}
            required={false}
          />
          <label className="text-xs">
            Customer type
            <select name="segment" defaultValue={offer?.segment ?? "any"} className={field}>
              <option value="any">Any business</option>
              <option value="ecommerce">E-commerce</option>
              <option value="local_premium">Local premium</option>
              <option value="launch_startup">Startup / launch</option>
            </select>
          </label>
          <label className="text-xs">
            Billing
            <select name="billing" defaultValue={offer?.billing ?? "one_time"} className={field}>
              <option value="one_time">One-time</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
          <TextField
            name="days"
            label="Delivery business days (optional)"
            type="number"
            initial={offer?.deliveryDays ?? ""}
            required={false}
          />
          <TextField
            name="revisions"
            label="Included revision rounds"
            type="number"
            initial={offer?.revisions ?? 1}
          />
          <label className="text-xs sm:col-span-2">
            Service description
            <textarea
              name="description"
              rows={3}
              maxLength={2000}
              defaultValue={offer?.description ?? ""}
              className={field}
            />
          </label>
          <label className="text-xs">
            Included deliverables (one per line)
            <textarea
              name="deliverables"
              rows={4}
              defaultValue={offer?.deliverables.join("\n") ?? ""}
              className={field}
              placeholder="One 30-second brand film"
            />
          </label>
          <label className="text-xs">
            Customer intake requirements (one per line)
            <textarea
              name="intake"
              rows={4}
              defaultValue={offer?.intakeRequirements.join("\n") ?? ""}
              className={field}
              placeholder="Approved logo and brand colors"
            />
          </label>
          <ServiceRecipeEditor steps={workflow} onChange={setWorkflow} />
          <TextField
            name="stripe"
            label="Stripe price ID (optional; verify separately)"
            initial={offer?.stripePriceId ?? ""}
            required={false}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={offer?.active ?? false} />
            Available for new proposals
          </label>
          <button className={action} type="submit">
            {save.isPending ? "Saving…" : "Save service"}
          </button>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Changing price or billing detaches an unchanged old Stripe price mapping. Existing
          agreements are not automatically repriced.
        </p>
        {save.isError && (
          <p role="alert" className="text-xs text-destructive">
            {save.error.message}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="text-xs text-primary">
            {save.data.checkoutMappingCleared
              ? "Saved. Stripe mapping cleared; configure a matching price before checkout."
              : "Service saved."}
          </p>
        )}
      </form>
    </details>
  );
}
function StudioCreditEditor({
  price,
  enabled,
  onSaved,
}: {
  price: Settings["studioPrices"][number];
  enabled: boolean;
  onSaved: () => void;
}) {
  const save = useMutation({
    mutationFn: async (credits: number) =>
      saveStudioCreditPriceFn({
        headers: await getConsoleAuthHeaders(),
        data: { operation: price.operation, credits, revision: price.revision },
      }),
    onSuccess: onSaved,
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(Number(new FormData(e.currentTarget).get("credits")));
      }}
      className="rounded-lg border border-border p-3 space-y-2"
    >
      <label className="block text-xs">
        {price.operation}
        <input
          name="credits"
          type="number"
          required
          min={1}
          max={1000}
          defaultValue={price.credits}
          disabled={!enabled || save.isPending}
          className={field}
        />
      </label>
      <button disabled={!enabled || save.isPending} className={action}>
        Save credits
      </button>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs">
          Saved
        </p>
      )}
    </form>
  );
}
function PlanEditor({
  plan,
  enabled,
  onSaved,
}: {
  plan: Plan;
  enabled: boolean;
  onSaved: () => void;
}) {
  const save = useMutation({
    mutationFn: async (f: FormData) =>
      saveAdminPlanFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          revision: plan.revision,
          slug: readEnum(planSlugs, plan.slug, "plan"),
          name: value(f, "name"),
          priceCents: value(f, "price") ? cents(value(f, "price")) : null,
          tagline: value(f, "tagline"),
          features: value(f, "features")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          featured: f.has("featured"),
          sortOrder: Number(value(f, "order")),
          allowedStudios: f.getAll("studio").filter(isAllowedStudio),
          deliveryModel: readEnum(deliveryModels, value(f, "delivery"), "delivery model"),
          allowManualQualitySelection: f.has("manual_quality"),
          monthlyCredits: Number(value(f, "monthly_credits")),
          stripeMonthlyPriceId: value(f, "monthly_price_id"),
          checkoutEnabled: f.has("checkout_enabled"),
        },
      }),
    onSuccess: onSaved,
  });
  return (
    <details className="rounded-xl border border-border bg-background p-3">
      <summary className="cursor-pointer font-medium text-sm">
        {plan.name} ·{" "}
        {plan.priceCents === null ? "Custom" : "$" + (plan.priceCents / 100).toFixed(2) + "/mo"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
        className="mt-3 space-y-3"
      >
        <fieldset
          disabled={!enabled || save.isPending}
          className="grid gap-3 sm:grid-cols-2 disabled:opacity-70"
        >
          <TextField name="name" label="Public plan name" initial={plan.name} />
          <TextField
            name="price"
            label="Monthly USD (blank for custom)"
            initial={plan.priceCents === null ? "" : (plan.priceCents / 100).toFixed(2)}
            required={false}
          />
          <TextField
            name="monthly_credits"
            label="Credits per paid month"
            initial={plan.monthlyCredits}
            type="number"
          />
          <TextField
            name="monthly_price_id"
            label="Stripe monthly price ID"
            initial={plan.stripeMonthlyPriceId}
            required={false}
          />
          <label className="flex gap-2 text-xs">
            <input type="checkbox" name="checkout_enabled" defaultChecked={plan.checkoutEnabled} />
            Offer online subscription checkout
          </label>
          <p className="text-xs text-muted-foreground">
            Existing contracts retain the agreed price and monthly credit allowance. Checkout
            requires server activation.
          </p>
          <TextField name="tagline" label="Tagline" initial={plan.tagline} required={false} />
          <TextField name="order" label="Display order" initial={plan.sortOrder} type="number" />
          <label className="text-xs sm:col-span-2">
            Public features (one per line)
            <textarea
              name="features"
              rows={4}
              defaultValue={plan.features.join("\n")}
              className={field}
            />
          </label>
          <label className="text-xs">
            Delivery model
            <select name="delivery" defaultValue={plan.deliveryModel} className={field}>
              <option value="self_service">Self-service</option>
              <option value="managed">Managed agency</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              name="manual_quality"
              defaultChecked={plan.allowManualQualitySelection}
            />
            Allow customer to choose quality
          </label>
          <div className="sm:col-span-2 space-y-2">
            <p className="font-semibold text-xs">Allowed studios (actual access)</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {studioNames.map((studio) => (
                <label key={studio} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    name="studio"
                    value={studio}
                    defaultChecked={plan.allowedStudios.includes(studio)}
                  />
                  {studio}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Changes affect future requests by customers with this plan. Managed delivery blocks
              self-service production.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input name="featured" type="checkbox" defaultChecked={plan.featured} />
            Featured plan
          </label>
          <button className={action}>Save plan</button>
        </fieldset>
        {save.isError && (
          <p role="alert" className="text-xs text-destructive">
            {save.error.message}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="text-xs text-primary">
            Public plan details saved.
          </p>
        )}
      </form>
    </details>
  );
}
export function AdminSettingsPanel() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["admin-settings"],
    queryFn: async () => getAdminSettingsFn({ headers: await getConsoleAuthHeaders() }),
    enabled: open,
  });
  const refresh = () => {
    void Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-settings"] }),
      qc.invalidateQueries({ queryKey: ["console-pipeline"] }),
      qc.invalidateQueries({ queryKey: ["console-header"] }),
      qc.invalidateQueries({ queryKey: ["plans"] }),
      qc.invalidateQueries({ queryKey: ["console-dashboard"] }),
    ]);
  };
  const save = useMutation({
    mutationFn: async (f: FormData) =>
      saveAdminWorkspaceFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          name: value(f, "name"),
          dailyDemoQuota: Number(value(f, "demos")),
          dailySendCap: Number(value(f, "sends")),
          revenueTargetCents: cents(value(f, "target")),
        },
      }),
    onSuccess: refresh,
  });
  const d = query.data;
  return (
    <section
      id="business-settings"
      className="scroll-mt-28 rounded-2xl border border-border bg-card p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Owner controls</p>
          <h3 className="font-display text-2xl">Business settings & pricing</h3>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-full border border-border px-4 py-2 text-xs"
        >
          {open ? "Close settings" : "Manage business"}
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        Change your commercial catalogue, public plan copy and daily limits without editing code.
      </p>
      {open && (
        <>
          {query.isPending && <p role="status">Loading settings…</p>}
          {query.isError && (
            <p role="alert" className="text-destructive text-sm">
              {query.error.message}
            </p>
          )}
          {d && (
            <>
              <form
                key={JSON.stringify(d.workspace)}
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate(new FormData(e.currentTarget));
                }}
                className="rounded-xl border border-border p-3 space-y-3"
              >
                <h4 className="font-semibold">Daily operations</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField name="name" label="Workspace name" initial={d.workspace.name} />
                  <TextField
                    name="target"
                    label="Monthly revenue goal (USD)"
                    initial={(d.workspace.revenueTargetCents / 100).toFixed(2)}
                  />
                  <TextField
                    name="demos"
                    label="Daily demo cap (1–5)"
                    initial={d.workspace.dailyDemoQuota}
                    type="number"
                  />
                  <TextField
                    name="sends"
                    label="Daily send cap (1–20)"
                    initial={d.workspace.dailySendCap}
                    type="number"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Timezone: {d.workspace.timezone}. Daily limits remain bounded by the current
                  safety policy.
                </p>
                <button disabled={save.isPending} className={action}>
                  Save daily settings
                </button>
                {save.isError && (
                  <p role="alert" className="text-xs text-destructive">
                    {save.error.message}
                  </p>
                )}
                {save.isSuccess && (
                  <p role="status" className="text-xs text-primary">
                    Saved.
                  </p>
                )}
              </form>
              {!d.canEditCatalogue && (
                <p className="rounded-lg border border-border p-3 text-sm">
                  The catalogue is shared across the platform. Set TRINITY_PLATFORM_OWNER_USER_ID to
                  your authenticated owner user ID in server secrets to enable global pricing edits.
                </p>
              )}
              {d.canEditCatalogue && <CustomerAccessEditor />}
              <h4 className="font-semibold">Agency services</h4>
              <OfferEditor enabled={d.canEditCatalogue} onSaved={refresh} />
              {d.offers.map((o) => (
                <OfferEditor
                  key={JSON.stringify(o)}
                  offer={o}
                  enabled={d.canEditCatalogue}
                  onSaved={refresh}
                />
              ))}
              <h4 className="font-semibold">Studio credit prices</h4>
              <p className="text-xs text-muted-foreground">
                New requests use these prices. Existing jobs and their recorded charges are
                unchanged.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {d.studioPrices.map((p) => (
                  <StudioCreditEditor
                    key={p.operation + ":" + p.revision}
                    price={p}
                    enabled={d.canEditCatalogue}
                    onSaved={refresh}
                  />
                ))}
              </div>
              <h4 className="font-semibold">Customer plans</h4>
              <p className="text-xs text-muted-foreground">
                These edits update published pricing and actual studio access. Configure paid plan
                prices and credit renewals here. Existing contracts retain their agreed terms.
              </p>
              {d.plans.map((p) => (
                <PlanEditor
                  key={JSON.stringify(p)}
                  plan={p}
                  enabled={d.canEditCatalogue}
                  onSaved={refresh}
                />
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
