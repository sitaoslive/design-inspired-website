import { z } from "zod";
export const productCurrency = z.enum(["USD", "EUR", "GBP", "COP"]);
export const productState = z.enum(["draft", "available", "archived"]);
export const productFields = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_-]{0,39}$/),
  title: z.string().trim().min(1).max(150),
  details: z.string().trim().max(1000),
  currency: productCurrency,
  priceMinor: z.number().int().min(1).max(1000000000),
  stock: z.number().int().min(0).max(100000),
  state: productState,
});
export const productRow = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  title: z.string(),
  details: z.string(),
  currency: productCurrency,
  price_minor: z.number().int().positive(),
  stock: z.number().int().nonnegative(),
  state: productState,
  revision: z.number().int().positive(),
});
export function parseMinorUnits(raw: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw))
    throw new Error("Enter a positive amount with at most two decimal places.");
  const [whole, fraction = ""] = raw.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return z.number().int().min(1).max(1000000000).parse(amount);
}
export function formatCataloguePrice(amount: number, currency: z.infer<typeof productCurrency>) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(amount / 100);
}
export function buildCatalogueEvidence(rows: unknown[], total: number) {
  const products = z
    .array(productRow)
    .parse(rows)
    .filter((p) => p.state === "available")
    .slice(0, 20)
    .map((p) => ({
      sku: p.sku,
      title: p.title,
      description: p.details.slice(0, 400),
      listedPrice: formatCataloguePrice(p.price_minor, p.currency),
      recordedStock: p.stock,
    }));
  return { totalRecordedProducts: total, complete: products.length === total, products };
}
