import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { getClientCatalogueFn, saveClientProductFn } from "@/lib/client-catalogue.functions";
import {
  formatCataloguePrice,
  parseMinorUnits,
  productFields,
  productRow,
} from "@/domain/client-catalogue";

type Product = z.infer<typeof productRow>;
const field = "mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm";
function ProductForm({ agentId, product }: { agentId: string; product?: Product }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: async (data: z.infer<typeof productFields>) =>
      saveClientProductFn({
        data: { ...data, agentId, revision: product?.revision ?? 0 },
        headers: await getConsoleAuthHeaders(),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["client-catalogue"] }),
  });
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try {
          const price = f.get("price");
          const stock = f.get("stock");
          if (typeof price !== "string" || typeof stock !== "string" || !/^\d+$/.test(stock))
            throw new Error("Check the price and stock.");
          const data = productFields.parse({
            sku: product?.sku ?? f.get("sku"),
            title: f.get("title"),
            details: f.get("details"),
            currency: f.get("currency"),
            priceMinor: parseMinorUnits(price),
            stock: Number(stock),
            state: f.get("state"),
          });
          setError("");
          mutation.mutate(data);
        } catch {
          setError(
            "Check all product fields. Use a valid unique SKU, positive price and whole-number stock.",
          );
        }
      }}
    >
      <label className="text-xs">
        SKU
        <input
          name="sku"
          required
          maxLength={40}
          readOnly={!!product}
          defaultValue={product?.sku ?? ""}
          className={field}
        />
      </label>
      <label className="text-xs">
        Artwork or product name
        <input
          name="title"
          required
          maxLength={150}
          defaultValue={product?.title ?? ""}
          className={field}
        />
      </label>
      <label className="text-xs sm:col-span-2">
        Description, medium, dimensions, edition or other verified facts
        <textarea
          name="details"
          maxLength={1000}
          rows={3}
          defaultValue={product?.details ?? ""}
          className={field}
        />
      </label>
      <label className="text-xs">
        Currency
        <select name="currency" defaultValue={product?.currency ?? "USD"} className={field}>
          {["USD", "EUR", "GBP", "COP"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className="text-xs">
        Price (major currency units)
        <input
          name="price"
          inputMode="decimal"
          required
          defaultValue={product ? (product.price_minor / 100).toFixed(2) : ""}
          className={field}
        />
      </label>
      <label className="text-xs">
        Units in stock
        <input
          name="stock"
          type="number"
          min={0}
          max={100000}
          step={1}
          required
          defaultValue={product?.stock ?? 1}
          className={field}
        />
      </label>
      <label className="text-xs">
        Status
        <select name="state" defaultValue={product?.state ?? "draft"} className={field}>
          <option value="draft">Draft — private</option>
          <option value="available">Available to assistant</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <button
        type="submit"
        disabled={mutation.isPending}
        className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
      >
        {product ? "Save changes" : "Add product"}
      </button>
      {(error || mutation.error) && (
        <p role="alert" className="text-xs text-destructive">
          {error || mutation.error?.message}
        </p>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Product saved.
        </p>
      )}
    </form>
  );
}
export function ClientCataloguePanel() {
  const q = useQuery({
    queryKey: ["client-catalogue"],
    queryFn: async () => getClientCatalogueFn({ headers: await getConsoleAuthHeaders() }),
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h2 className="font-display text-2xl">My collection</h2>
      <p className="text-sm text-muted-foreground">
        Maintain your real catalogue and recorded stock. Available products inform your assistant.
        This is not a public storefront or checkout; stock must be updated manually until the order
        integration is enabled.
      </p>
      {q.isPending && <p className="text-sm">Loading collection…</p>}
      {q.error && (
        <p role="alert" className="text-sm text-destructive">
          {q.error.message}
        </p>
      )}
      {q.data?.length === 0 && (
        <p className="text-sm">
          Your administrator must create your private business profile first.
        </p>
      )}
      {q.data?.map((a) => (
        <article key={a.id} className="space-y-3 rounded-lg border border-border p-3">
          <h3 className="font-semibold">
            {a.name} · {a.products.length} products
          </h3>
          <details>
            <summary className="cursor-pointer font-semibold text-primary">
              Add artwork or product
            </summary>
            <div className="mt-3">
              <ProductForm agentId={a.id} />
            </div>
          </details>
          {a.products.map((p) => (
            <details key={p.id} className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm">
                <strong>{p.title}</strong> · {formatCataloguePrice(p.price_minor, p.currency)} ·{" "}
                {p.stock === 0 ? "Out of stock" : p.stock + " in stock"} · {p.state}
              </summary>
              <div className="mt-3">
                <ProductForm key={p.revision} agentId={a.id} product={p} />
              </div>
            </details>
          ))}
        </article>
      ))}
    </section>
  );
}
