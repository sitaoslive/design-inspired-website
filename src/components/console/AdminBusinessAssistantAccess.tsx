import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAdminBusinessAssistantAccessFn,
  saveAdminBusinessAssistantAccessFn,
} from "@/lib/business-assistant-access.functions";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { adminActionClass, adminFieldClass, readFormValue } from "./AdminSettingsFormUtils";

export function AdminBusinessAssistantAccess({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const queryKey = ["admin-business-assistant-access", userId];
  const access = useQuery({
    queryKey,
    queryFn: async () =>
      getAdminBusinessAssistantAccessFn({
        headers: await getConsoleAuthHeaders(),
        data: { userId },
      }),
  });
  const save = useMutation({
    mutationFn: async (form: FormData) =>
      saveAdminBusinessAssistantAccessFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          userId,
          monthlyRequests: Number(readFormValue(form, "monthlyRequests")),
          days: Number(readFormValue(form, "days")),
          reason: readFormValue(form, "reason"),
          revoke: readFormValue(form, "action") === "revoke",
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey });
    },
  });
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h5 className="text-sm font-semibold">Business assistant access</h5>
      <p className="text-xs leading-5 text-muted-foreground">
        Activate a time-limited MUSE pilot without Stripe. This is separate from creative credits
        and never records a payment. Changing access does not reset usage already consumed.
      </p>
      {access.isError && (
        <p role="alert" className="text-xs text-destructive">
          {access.error.message}
        </p>
      )}
      {access.isPending && (
        <p role="status" className="text-xs">
          Checking assistant access…
        </p>
      )}
      {access.data && (
        <>
          <p className="rounded-lg border border-border p-3 text-xs">
            {access.data.status.replaceAll("_", " ")} · {access.data.remaining} of{" "}
            {access.data.monthlyLimit} requests left
            {access.data.expiresAt
              ? ` · Expires ${new Date(access.data.expiresAt).toLocaleDateString()}`
              : ""}
            {!access.data.enabled ? " · Platform execution paused" : ""}
          </p>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate(new FormData(event.currentTarget));
            }}
          >
            <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs">
                Monthly request allowance
                <input
                  name="monthlyRequests"
                  type="number"
                  min={1}
                  max={10000}
                  required
                  defaultValue={access.data.monthlyLimit || 100}
                  className={adminFieldClass}
                />
              </label>
              <label className="text-xs">
                Duration in days
                <input
                  name="days"
                  type="number"
                  min={1}
                  max={365}
                  required
                  defaultValue={30}
                  className={adminFieldClass}
                />
              </label>
              <label className="text-xs">
                Action
                <select name="action" className={adminFieldClass}>
                  <option value="grant">Grant / update</option>
                  <option value="revoke">Revoke</option>
                </select>
              </label>
              <label className="text-xs">
                Audit reason
                <input name="reason" required maxLength={500} className={adminFieldClass} />
              </label>
              <button className={adminActionClass} type="submit">
                {save.isPending ? "Saving…" : "Save MUSE access"}
              </button>
            </fieldset>
          </form>
        </>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Access updated. No payment recorded.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
    </section>
  );
}
