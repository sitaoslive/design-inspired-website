import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { listCustomerHostedFn } from "@/lib/hosted-agent.functions";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { supabase } from "@/integrations/supabase/client";
import { HostedAgentPanel } from "./HostedAgentPanel";
import { ClientEducationPanel } from "./ClientEducationPanel";
import { ClientCataloguePanel } from "./ClientCataloguePanel";
import { AccountSecurityPanel } from "./AccountSecurityPanel";

export function ClientBusinessDashboard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const agents = useQuery({
    queryKey: ["my-hosted-agents"],
    queryFn: async () => listCustomerHostedFn({ headers: await getConsoleAuthHeaders() }),
  });
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", search: { view: "business" }, replace: true });
  }
  return (
    <section className="mx-auto min-h-screen max-w-4xl space-y-5 px-5 pb-20 pt-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="eyebrow">Private business workspace</p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="text-sm text-primary underline"
        >
          Sign out
        </button>
      </div>
      <h1 className="font-display text-4xl">
        Your business. <span className="text-primary">Your AI.</span>
      </h1>
      <p className="text-sm text-muted-foreground">
        Your private assistant uses your approved business information. No access to Trinity HQ,
        other clients or external provider controls.
      </p>
      {agents.isPending && <p role="status">Checking your assistant…</p>}
      {agents.error && (
        <div role="alert" className="rounded-xl border border-border p-4">
          <p>{agents.error.message}</p>
          <button
            type="button"
            onClick={() => void agents.refetch()}
            className="mt-2 text-primary underline"
          >
            Try again
          </button>
        </div>
      )}
      {agents.data?.length === 0 && (
        <div className="rounded-xl border border-border p-5">
          <h2 className="font-display text-xl">Your access is not active yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Ask your Trinity administrator to confirm your account and activate your private
            business assistant. If your access has expired or been paused, contact the
            administrator.
          </p>
          <button
            type="button"
            onClick={() => void agents.refetch()}
            className="mt-3 text-primary underline"
          >
            Check access again
          </button>
        </div>
      )}
      {!!agents.data?.length && <HostedAgentPanel />}
      <ClientCataloguePanel />
      <ClientEducationPanel />
      <AccountSecurityPanel />
      <p className="text-center text-xs text-muted-foreground">Powered by TRINITY</p>
    </section>
  );
}
