import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listHostedAdminFn,
  provisionHostedAgentFn,
  setHostedStateFn,
} from "@/lib/hosted-agent.functions";
import { ClientProvisionWizard, type ClientDraft } from "./ClientProvisionWizard";

export function HostedAgentFactoryPanel() {
  const qc = useQueryClient();
  const key = ["hosted-agents-admin"];
  const [linkStatus, setLinkStatus] = useState("");
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listHostedAdminFn({ headers: await getConsoleAuthHeaders() }),
  });
  const create = useMutation({
    mutationFn: async (data: ClientDraft) =>
      provisionHostedAgentFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const change = useMutation({
    mutationFn: async (data: { id: string; state: "active" | "paused" }) =>
      setHostedStateFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <section className="space-y-3 rounded-xl border border-border p-4">
      <h3 className="font-display text-xl">My clients</h3>
      <p className="text-xs text-muted-foreground">
        Private, account-based hosted assistants with approved business knowledge and a fixed
        allowance. No external actions, tools or automatic billing. The customer must already have a
        verified account.
      </p>
      <div className="space-y-2 rounded-lg border border-border p-3">
        <p className="font-semibold text-sm">1. Invite your client to register</p>
        <p className="text-xs text-muted-foreground">
          Share the business signup page from your verified deployment. The link grants no
          permissions; the client must confirm their own email.
        </p>
        <button
          type="button"
          className="text-primary underline text-sm"
          onClick={() => {
            const url = new URL("/auth?view=business", window.location.origin);
            void navigator.clipboard
              .writeText(url.href)
              .then(() => setLinkStatus("Registration link copied. Send it to your client."))
              .catch(() =>
                setLinkStatus(
                  "Copy unavailable. Open your verified app origin followed by /auth?view=business.",
                ),
              );
          }}
        >
          Copy client registration link
        </button>
        {linkStatus && (
          <p role="status" className="text-xs">
            {linkStatus}
          </p>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          2. Add new client assistant
        </summary>
        <div className="mt-3">
          <ClientProvisionWizard
            pending={create.isPending}
            created={create.isSuccess}
            onCreate={(draft) => create.mutate(draft)}
            onReset={() => create.reset()}
          />
        </div>
      </details>
      {(q.error || create.error || change.error) && (
        <p role="alert" className="text-xs text-destructive">
          {q.error?.message || create.error?.message || change.error?.message}
        </p>
      )}
      <button
        type="button"
        className="text-sm text-primary underline"
        onClick={() => {
          const url = new URL("/account?view=business", window.location.origin);
          void navigator.clipboard
            .writeText(url.href)
            .then(() => setLinkStatus("Business dashboard link copied."))
            .catch(() =>
              setLinkStatus(
                "Copy unavailable. Open your verified app origin followed by /account?view=business.",
              ),
            );
        }}
      >
        Copy client dashboard link
      </button>
      {q.data?.map((a) => (
        <article key={a.id} className="space-y-2 rounded-lg border border-border p-3 text-sm">
          <p className="font-semibold">
            {a.name} · {a.state}
          </p>
          <p className="text-xs">
            {a.turn_limit} attempts total · expires {new Date(a.expires_at).toLocaleDateString()}
          </p>
          {a.state === "active" ? (
            <button
              type="button"
              onClick={() => change.mutate({ id: a.id, state: "paused" })}
              disabled={change.isPending}
              className="text-xs text-destructive underline"
            >
              Pause access
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                change.mutate({ id: a.id, state: "active" });
              }}
              className="space-y-2"
            >
              <label className="flex gap-2 text-xs">
                <input type="checkbox" required />
                3. I verified the configuration, customer agreement and hosting costs.
              </label>
              <button
                type="submit"
                disabled={change.isPending}
                className="text-xs text-primary underline"
              >
                Activate private access
              </button>
            </form>
          )}
        </article>
      ))}
    </section>
  );
}
