import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  getCustomerBilling,
  startCustomerCheckout,
  openCustomerBillingPortal,
  reconcileCustomerCheckout,
} from "./customer-billing.server";
export const getCustomerBillingFn = createServerFn({ method: "GET" }).handler(() =>
  getCustomerBilling(),
);
export const startCustomerCheckoutFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        planSlug: z.enum(["spark", "director", "studio"]),
        revision: z.number().int().positive(),
      })
      .parse(d),
  )
  .handler(({ data }) => startCustomerCheckout(data));
export const openCustomerBillingPortalFn = createServerFn({ method: "POST" }).handler(() =>
  openCustomerBillingPortal(),
);

export const reconcileCustomerCheckoutFn = createServerFn({ method: "POST" }).handler(() =>
  reconcileCustomerCheckout(),
);
