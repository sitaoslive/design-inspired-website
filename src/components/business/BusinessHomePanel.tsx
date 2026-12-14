import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  CircleAlert,
  Clock3,
  MessageSquareText,
  Send,
  Sparkles,
  Target,
  Workflow,
} from "lucide-react";
import type {
  BusinessTab,
  CustomerBusinessApproval,
  CustomerBusinessMessage,
  CustomerBusinessProfile,
  CustomerBusinessSummary,
  CustomerBusinessTask,
} from "@/domain/customer-business";

interface BusinessHomePanelProps {
  profile: CustomerBusinessProfile | null;
  summary: CustomerBusinessSummary;
  messages: CustomerBusinessMessage[];
  tasks: CustomerBusinessTask[];
  approvals: CustomerBusinessApproval[];
  message: string;
  sending: boolean;
  canSend: boolean;
  onMessageChange: (value: string) => void;
  onSend: () => void;
  onQuickPrompt: (value: string) => void;
  onNavigate: (tab: BusinessTab) => void;
  onTaskStatusChange: (taskId: string, status: "in_progress" | "completed") => void;
}

const quickPrompts = [
  "Find the biggest opportunities to grow my business.",
  "Build a practical 30-day marketing plan.",
  "Help me organise sales and customer follow-ups.",
  "Review my operations and identify bottlenecks.",
];

function dateLabel(value: string): string {
  if (!value) return "Just added";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Recently" : date.toLocaleDateString();
}

function statusLabel(status: CustomerBusinessTask["status"]): string {
  if (status === "in_progress") return "In progress";
  if (status === "awaiting_approval") return "Awaiting approval";
  if (status === "blocked") return "Blocked";
  if (status === "completed") return "Completed";
  if (status === "cancelled") return "Cancelled";
  return "Open";
}

export function BusinessHomePanel(props: BusinessHomePanelProps) {
  const activeTasks = props.tasks
    .filter((task) => task.status !== "completed" && task.status !== "cancelled")
    .slice(0, 5);
  const attention = props.approvals
    .filter((item) => item.status === "pending" || item.status === "needs_connection")
    .slice(0, 4);

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-5 rounded-3xl border border-border bg-card p-6 md:flex-row md:items-end md:p-8">
        <div>
          <p className="eyebrow">— Your business, in one place</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl leading-[0.95] md:text-6xl">
            {props.profile?.businessName ? (
              <>
                Let's move <span className="text-primary">{props.profile.businessName}</span>{" "}
                forward.
              </>
            ) : (
              <>
                Your business. <span className="text-primary">One intelligence.</span>
              </>
            )}
          </h1>
          <p className="mt-4 max-w-2xl text-sm text-muted-foreground md:text-base">
            Your daily review comes first. Tell me what you need only when something new comes up.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-2 text-xs font-semibold text-primary">
          <span className="size-2 animate-pulse rounded-full bg-primary" />
          MUSE business assistant
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={<Workflow className="size-4" />}
          label="Open priorities"
          value={props.summary.openTasks}
          detail="Tasks being tracked"
        />
        <MetricCard
          icon={<Target className="size-4" />}
          label="Active goals"
          value={props.summary.activeGoals}
          detail="Business outcomes"
        />
        <MetricCard
          icon={<CircleAlert className="size-4" />}
          label="Needs attention"
          value={props.summary.pendingApprovals}
          detail="Approvals or connections"
        />
        <MetricCard
          icon={<CheckCircle2 className="size-4" />}
          label="Connected systems"
          value={props.summary.connectedApps}
          detail="Verified live connections"
        />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.35fr_0.85fr]">
        <div className="overflow-hidden rounded-3xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Bot className="size-5" />
              </div>
              <div>
                <p className="font-semibold">MUSE</p>
                <p className="text-xs text-muted-foreground">Your executive business assistant</p>
              </div>
            </div>
            <span className="rounded-full border border-border px-3 py-1 text-[10px] uppercase tracking-widest text-muted-foreground">
              One interface
            </span>
          </div>
          <div className="max-h-[360px] min-h-[230px] space-y-4 overflow-y-auto p-5">
            {props.messages.length === 0 ? (
              <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5">
                <div className="flex items-center gap-2 text-primary">
                  <Sparkles className="size-4" />
                  <span className="text-xs font-bold uppercase tracking-widest">
                    Ready when you are
                  </span>
                </div>
                <p className="mt-3 max-w-xl text-sm leading-6 text-foreground">
                  I can help you plan growth, organise sales, improve marketing, structure
                  operations and identify what needs your attention. I will use confirmed business
                  information and tell you when a connected system is required.
                </p>
              </div>
            ) : (
              props.messages.map((item) => (
                <div
                  key={item.id}
                  className={item.role === "user" ? "ml-auto max-w-[88%]" : "mr-auto max-w-[94%]"}
                >
                  <div
                    className={
                      item.role === "user"
                        ? "rounded-2xl rounded-br-sm bg-primary px-4 py-3 text-sm text-primary-foreground"
                        : "rounded-2xl rounded-bl-sm border border-border bg-background px-4 py-3 text-sm leading-6"
                    }
                  >
                    <p className="whitespace-pre-wrap">{item.content}</p>
                  </div>
                  <p className="mt-1 px-1 text-[10px] text-muted-foreground">
                    {item.role === "user" ? "You" : "MUSE"} · {dateLabel(item.createdAt)}
                  </p>
                </div>
              ))
            )}
            {props.sending && (
              <p className="text-xs text-muted-foreground" role="status">
                MUSE is thinking through the request…
              </p>
            )}
          </div>
          <form
            className="border-t border-border p-4"
            onSubmit={(event) => {
              event.preventDefault();
              props.onSend();
            }}
          >
            <label htmlFor="muse-business-message" className="sr-only">
              Tell Trinity what you need
            </label>
            <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:border-primary/60">
              <textarea
                id="muse-business-message"
                value={props.message}
                onChange={(event) => props.onMessageChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    props.onSend();
                  }
                }}
                maxLength={4000}
                rows={2}
                placeholder="Tell Trinity what you want handled…"
                className="max-h-32 min-h-12 flex-1 resize-y bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground"
              />
              <button
                type="submit"
                disabled={!props.canSend || !props.message.trim() || props.sending}
                className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Send message to MUSE"
              >
                <Send className="size-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!props.canSend || props.sending}
                  onClick={() => props.onQuickPrompt(prompt)}
                  className="rounded-full border border-border px-3 py-1.5 text-[11px] text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
                >
                  {prompt}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
              Trinity can organise internal work immediately. External actions remain approval-gated
              and require a verified, active integration.
            </p>
          </form>
        </div>

        <div className="space-y-6">
          <div className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="eyebrow">— Live priorities</p>
                <h2 className="mt-1 font-display text-3xl">Needs your attention</h2>
              </div>
              <button
                type="button"
                onClick={() => props.onNavigate("approvals")}
                className="rounded-full border border-border p-2 text-muted-foreground hover:border-primary hover:text-primary"
                aria-label="Open approvals"
              >
                <ArrowUpRight className="size-4" />
              </button>
            </div>
            {attention.length === 0 ? (
              <p className="mt-5 rounded-2xl bg-background p-4 text-sm text-muted-foreground">
                Nothing is waiting for approval right now.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {attention.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-border p-3">
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {item.summary ||
                        "A decision is required before this action can move forward."}
                    </p>
                    <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-primary">
                      {item.status === "needs_connection"
                        ? "Connection required"
                        : "Review required"}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => props.onNavigate("approvals")}
              className="mt-4 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary hover:underline"
            >
              Review activity <ArrowRight className="size-3.5" />
            </button>
          </div>
          <div className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="eyebrow">— Execution</p>
                <h2 className="mt-1 font-display text-3xl">What Trinity is working on</h2>
              </div>
              <Clock3 className="size-5 text-primary" />
            </div>
            {activeTasks.length === 0 ? (
              <p className="mt-5 rounded-2xl bg-background p-4 text-sm text-muted-foreground">
                Your recorded task list is clear. Review your daily intelligence for the next
                priority.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {activeTasks.map((task) => (
                  <div key={task.id} className="rounded-2xl border border-border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">{task.title}</p>
                        <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">
                          {task.department.replaceAll("_", " ")} · {statusLabel(task.status)}
                        </p>
                      </div>
                      {task.status === "open" ? (
                        <button
                          type="button"
                          onClick={() => props.onTaskStatusChange(task.id, "in_progress")}
                          className="shrink-0 rounded-full border border-primary/40 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-primary hover:bg-primary/10"
                        >
                          Start
                        </button>
                      ) : task.status === "in_progress" ? (
                        <button
                          type="button"
                          onClick={() => props.onTaskStatusChange(task.id, "completed")}
                          className="shrink-0 rounded-full border border-primary/40 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-primary hover:bg-primary/10"
                        >
                          Done
                        </button>
                      ) : null}
                    </div>
                    {task.blockedReason && (
                      <p className="mt-2 text-xs text-muted-foreground">{task.blockedReason}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => props.onNavigate("business")}
              className="mt-4 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary hover:underline"
            >
              Manage priorities <ArrowRight className="size-3.5" />
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-primary">
            <MessageSquareText className="size-4" />
            <p className="eyebrow">Business intelligence</p>
          </div>
          <h3 className="mt-3 font-display text-3xl">Evidence before assumptions.</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Connect your CRM, commerce and finance systems to unlock verified customer, revenue and
            performance insights. Trinity will not invent business metrics.
          </p>
          <button
            type="button"
            onClick={() => props.onNavigate("settings")}
            className="mt-4 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary hover:underline"
          >
            Review connections <ArrowRight className="size-3.5" />
          </button>
        </div>
        <div className="rounded-3xl border border-primary/20 bg-primary/5 p-5">
          <p className="eyebrow text-primary">— Your operating principle</p>
          <h3 className="mt-3 font-display text-3xl">
            You set the direction. Trinity coordinates the work.
          </h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            One assistant, a coordinated specialist workforce and a clear approval boundary. The
            complexity stays behind the interface.
          </p>
        </div>
      </section>
    </div>
  );
}

function MetricCard(props: { icon: ReactNode; label: string; value: number; detail: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-xs">{props.label}</span>
        <span className="text-primary">{props.icon}</span>
      </div>
      <p className="mt-3 font-display text-4xl">{props.value}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{props.detail}</p>
    </div>
  );
}
