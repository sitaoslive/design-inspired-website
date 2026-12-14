import { Check, Link2, ShieldCheck, X } from "lucide-react";
import {
  BUSINESS_CONNECTORS,
  type CustomerBusinessApproval,
  type CustomerBusinessConnection,
} from "@/domain/customer-business";

interface BusinessApprovalsPanelProps {
  approvals: CustomerBusinessApproval[];
  connections: CustomerBusinessConnection[];
  onDecision: (approvalId: string, decision: "approved" | "rejected") => void;
  onRequestConnection: (providerKey: CustomerBusinessConnection["providerKey"]) => void;
}

export function BusinessApprovalsPanel(props: BusinessApprovalsPanelProps) {
  const connectionStatus = (key: CustomerBusinessApproval["connectorKey"]) =>
    key
      ? (props.connections.find((item) => item.providerKey === key)?.status ?? "revoked")
      : "revoked";
  return (
    <section className="rounded-3xl border border-border bg-card p-6 md:p-8">
      <div className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ShieldCheck className="size-5" />
        </div>
        <div>
          <p className="eyebrow">— Human control</p>
          <h1 className="mt-1 font-display text-4xl md:text-5xl">Your approval desk.</h1>
        </div>
      </div>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
        Trinity can prepare work, but external communication, publishing, financial activity and
        changes to connected systems require your authorisation.
      </p>
      {props.approvals.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-border p-8 text-center">
          <ShieldCheck className="mx-auto size-6 text-primary" />
          <p className="mt-3 font-semibold">No decisions waiting.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            When MUSE prepares an external action, it will appear here before anything is executed.
          </p>
        </div>
      ) : (
        <div className="mt-8 space-y-3">
          {props.approvals.map((approval) => {
            const connector = approval.connectorKey
              ? BUSINESS_CONNECTORS.find((item) => item.key === approval.connectorKey)
              : undefined;
            const connected = approval.connectorKey
              ? connectionStatus(approval.connectorKey) === "connected"
              : false;
            const needsConnection = approval.status === "needs_connection" || !connected;
            return (
              <article key={approval.id} className="rounded-2xl border border-border p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-2xl">
                    <p className="text-sm font-semibold">{approval.title}</p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {approval.summary || "Review the proposed action before it can proceed."}
                    </p>
                    <p className="mt-3 text-[10px] uppercase tracking-widest text-muted-foreground">
                      {approval.actionType.replaceAll("_", " ")}
                      {connector ? ` · ${connector.name}` : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-widest ${approval.status === "approved" ? "border-primary/40 text-primary" : approval.status === "rejected" ? "border-border text-muted-foreground" : "border-orange-500/40 text-orange-400"}`}
                  >
                    {approval.status.replaceAll("_", " ")}
                  </span>
                </div>
                {needsConnection &&
                approval.status !== "approved" &&
                approval.status !== "rejected" &&
                connector ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      Connect {connector.name} before Trinity can prepare this action for
                      authorisation.
                    </p>
                    <button
                      type="button"
                      onClick={() => props.onRequestConnection(connector.key)}
                      className="inline-flex items-center gap-2 rounded-full border border-primary/50 px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-primary hover:bg-primary/10"
                    >
                      <Link2 className="size-3.5" />
                      Request connection
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onDecision(approval.id, "rejected")}
                      className="rounded-full border border-border px-4 py-2 text-xs text-muted-foreground"
                    >
                      Reject
                    </button>
                  </div>
                ) : approval.status === "pending" ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => props.onDecision(approval.id, "approved")}
                      className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-primary-foreground"
                    >
                      <Check className="size-3.5" />
                      Authorise
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onDecision(approval.id, "rejected")}
                      className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground hover:border-destructive hover:text-destructive"
                    >
                      <X className="size-3.5" />
                      Reject
                    </button>
                  </div>
                ) : approval.status === "approved" ? (
                  <p className="mt-4 rounded-xl bg-primary/5 p-3 text-xs leading-5 text-muted-foreground">
                    Authorisation is recorded. No external action has run; a verified connector
                    execution handler must be active before Trinity can perform it.
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-[11px] leading-5 text-muted-foreground">
        Approval is not proof of execution. Trinity records consent separately and only reports an
        action as completed after receiving verifiable provider confirmation.
      </p>
    </section>
  );
}
