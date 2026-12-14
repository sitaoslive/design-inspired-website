import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { customerServiceKeys } from "@/domain/customer-service-entitlements";
import {
  listAdminCustomerServiceEntitlements,
  listCustomerServiceEntitlements,
  saveCustomerServiceEntitlement,
} from "./customer-service-entitlements.server";

export const listCustomerServiceEntitlementsFn = createServerFn({ method: "GET" }).handler(() =>
  listCustomerServiceEntitlements(),
);

export const listAdminCustomerServiceEntitlementsFn = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(({ data }) => listAdminCustomerServiceEntitlements(data.userId));

export const saveCustomerServiceEntitlementFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        userId: z.string().uuid(),
        serviceKey: z.enum(customerServiceKeys),
        allowanceUnits: z.number().int().min(1).max(100000),
        periodUnit: z.enum(["monthly", "lifetime"]),
        days: z.number().int().min(1).max(3650),
        reason: z.string().trim().min(1).max(500),
        revoke: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data }) => saveCustomerServiceEntitlement(data));
