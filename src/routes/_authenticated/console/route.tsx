import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Brain,
  Cpu,
  Kanban,
  ListChecks,
  Sparkles,
  Users,
} from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import { fetchConsoleHeaderFn } from "@/lib/console.functions";
import { ConsoleGlobalSearch } from "@/components/console/ConsoleGlobalSearch";

export const Route = createFileRoute("/_authenticated/console")({
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && data.nextLevel === "aal2" && data.currentLevel !== "aal2") {
      throw redirect({ to: "/account" });
    }
  },
  component: ConsoleShell,
  head: () => ({
    meta: [
      { title: "Trinity Studio Console — Owner Command Centre" },
      { name: "robots", content: "noindex" },
    ],
  }),
});

const consoleTabs = [
  { to: "/console/dashboard", label: "Today", icon: BarChart3 },
  { to: "/console/trinity", label: "TRINITY", icon: Sparkles },
  { to: "/console/queue", label: "Approvals", icon: ListChecks },
  { to: "/console/prospects", label: "Find clients", icon: Users },
  { to: "/console/pipeline", label: "Sales & delivery", icon: Kanban },
  { to: "/console/brain", label: "Business knowledge", icon: Brain },
  { to: "/console/models", label: "Connections & pricing", icon: Cpu },
] as const;

function ConsoleShell() {
  const headerQuery = useQuery({
    queryKey: ["console-header"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return fetchConsoleHeaderFn({ headers });
    },
    refetchInterval: 30_000,
  });

  const summary = headerQuery.data;

  return (
    <div className="min-h-screen bg-background pb-24 pt-24">
      <div className="mx-auto max-w-7xl px-5">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">— Owner Command Centre</p>
            <h1 className="mt-1 font-display text-3xl tracking-tight">
              {summary?.workspaceName ?? "Trinity AI Studio"}{" "}
              <span className="text-primary">Console</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs uppercase tracking-wider">
            <span className="rounded-full border border-border bg-background px-4 py-2">
              Demos today:{" "}
              <strong className="text-primary">
                {summary?.demosApprovedToday ?? "—"}/{summary?.dailyDemoQuota ?? "—"}
              </strong>
            </span>
            <span className="rounded-full border border-border bg-background px-4 py-2">
              Sends:{" "}
              <strong>
                {summary?.sendsToday ?? "—"}/{summary?.dailySendCap ?? "—"}
              </strong>
            </span>
            <span
              className={`rounded-full border px-4 py-2 ${
                (summary?.repliesWaiting ?? 0) > 0
                  ? "border-destructive bg-destructive/15 text-destructive"
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              Replies waiting: <strong>{summary?.repliesWaiting ?? "—"}</strong>
            </span>
          </div>
        </div>

        {(summary?.repliesWaiting ?? 0) > 0 && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="size-4 shrink-0" />
              <span>
                {summary?.repliesWaiting} prospect{" "}
                {summary?.repliesWaiting === 1 ? "reply is" : "replies are"} waiting. Target
                response time: under 1 hour.
              </span>
            </div>
            <Link
              to="/console/pipeline"
              className="rounded-full bg-destructive px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-destructive-foreground"
            >
              Open Pipeline
            </Link>
          </div>
        )}

        {summary?.setupRequired && (
          <div className="mt-4 rounded-xl border border-primary/50 bg-primary/10 px-4 py-3 text-sm">
            <p className="font-semibold text-primary">Database Setup Required</p>
            <p className="mt-1 text-muted-foreground">
              Apply the SQL migrations in <code>supabase/migrations/</code> (or{" "}
              <code>docs/sql/ALL_MIGRATIONS_COMBINED.sql</code>) in your Supabase project, then seed
              your workspace in <code>workspaces</code> and <code>workspace_members</code>.
            </p>
          </div>
        )}

        {headerQuery.isError && (
          <div className="mt-4 rounded-xl border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {headerQuery.error.message}
          </div>
        )}

        <section className="mt-4 rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="eyebrow">— What needs your attention?</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/console/trinity"
              className="rounded-lg border border-border p-3 text-sm hover:border-primary"
            >
              <strong>Ask TRINITY</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                Plan your next move or review priorities.
              </p>
            </Link>
            <Link
              to="/console/queue"
              className="rounded-lg border border-border p-3 text-sm hover:border-primary"
            >
              <strong>Review approvals</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                Approve creative work and outbound drafts.
              </p>
            </Link>
            <Link
              to="/console/pipeline"
              className="rounded-lg border border-border p-3 text-sm hover:border-primary"
            >
              <strong>Manage clients & sales</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary
                  ? `${summary.repliesWaiting} replies waiting`
                  : "Review deals and production projects."}
              </p>
            </Link>
            <Link
              to="/console/models"
              className="rounded-lg border border-border p-3 text-sm hover:border-primary"
            >
              <strong>Integration setup</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                See missing configuration and AI budget controls.
              </p>
            </Link>
          </div>
        </section>
        <ConsoleGlobalSearch />

        <nav
          className="mt-6 flex flex-wrap gap-2 border-b border-border pb-4"
          aria-label="Console navigation"
        >
          {consoleTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs font-bold uppercase tracking-widest text-muted-foreground transition hover:border-primary hover:text-foreground"
                activeProps={{
                  className:
                    "inline-flex items-center gap-2 rounded-full border border-primary bg-primary px-4 py-2 text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-glow",
                }}
              >
                <Icon className="size-3.5" />
                {tab.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-6">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
