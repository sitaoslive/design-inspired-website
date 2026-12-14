import { TrinityProviderRegistryPanel } from "@/components/console/TrinityProviderRegistryPanel";
import { AdminSettingsPanel } from "@/components/console/AdminSettingsPanel";
import { IntegrationSetupPanel } from "@/components/console/IntegrationSetupPanel";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Activity,
  Cpu,
  Database,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  clearWorkspaceAiCacheFn,
  disconnectNeokensFn,
  getModelCommandCentreFn,
  runNeokensSmokeTestFn,
  setEmergencyStopFn,
  testAndSyncNeokensFn,
  updateNeokensRoutingFn,
} from "@/lib/neokens.functions";
import { formatUsdFromCents } from "@/domain/pricing";
import type { RoutingMode } from "@/domain/ai-router";

export const Route = createFileRoute("/_authenticated/console/models")({
  component: ModelCommandCentrePage,
});

function ModelCommandCentrePage() {
  const qc = useQueryClient();
  const [wizardKey, setWizardKey] = useState("");
  const [smokeModel, setSmokeModel] = useState("gpt-4o-mini");
  const [showRotateHelp, setShowRotateHelp] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [routingMode, setRoutingMode] = useState<RoutingMode>("balanced");
  const [manualModelId, setManualModelId] = useState("");
  const [dailyLimit, setDailyLimit] = useState("5000");
  const [weeklyLimit, setWeeklyLimit] = useState("25000");
  const [monthlyLimit, setMonthlyLimit] = useState("100000");

  const query = useQuery({
    queryKey: ["console-model-command-centre"],
    queryFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return getModelCommandCentreFn({ headers });
    },
  });

  useEffect(() => {
    const conn = query.data?.connection;
    if (conn) {
      setRoutingMode(conn.defaultRoutingMode);
      setManualModelId(conn.manualModelId ?? "");
      setDailyLimit(String(conn.dailyLimitCents));
      setWeeklyLimit(String(conn.weeklyLimitCents));
      setMonthlyLimit(String(conn.monthlyLimitCents));
    }
  }, [query.data?.connection]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["console-model-command-centre"] });

  const testMut = useMutation({
    mutationFn: async (overrideKey?: string) => {
      const headers = await getConsoleAuthHeaders();
      return testAndSyncNeokensFn({
        data: overrideKey ? { overrideKey } : undefined,
        headers,
      });
    },
    onSuccess: async (res) => {
      setStatusMsg(
        res.ok
          ? `Connected to Neokens V2 (${res.modelCount} models retrieved in ${res.latencyMs}ms).`
          : `Connection failed: ${res.error ?? "unknown"}`,
      );
      await invalidate();
    },
    onError: (err) => setStatusMsg(err.message),
  });

  const smokeMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return runNeokensSmokeTestFn({
        data: {
          modelId: smokeModel,
          ...(wizardKey.trim() ? { overrideKey: wizardKey.trim() } : {}),
        },
        headers,
      });
    },
    onSuccess: async (res) => {
      setStatusMsg(
        `Test request succeeded (${res.latencyMs}ms, ${res.tokens} tokens): "${res.reply}"`,
      );
      await invalidate();
    },
    onError: (err) => setStatusMsg(err.message),
  });

  const disconnectMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return disconnectNeokensFn({ headers });
    },
    onSuccess: async () => {
      setStatusMsg("Neokens gateway marked disconnected.");
      await invalidate();
    },
  });

  const stopMut = useMutation({
    mutationFn: async (enabled: boolean) => {
      const headers = await getConsoleAuthHeaders();
      return setEmergencyStopFn({ data: { enabled }, headers });
    },
    onSuccess: async (res) => {
      setStatusMsg(
        res.emergencyStopActive
          ? "Emergency Spending Stop ACTIVATED — paid AI execution paused."
          : "Emergency Spending Stop cleared — daily budget restored to $50.00.",
      );
      await invalidate();
    },
  });

  const routingMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return updateNeokensRoutingFn({
        data: {
          defaultRoutingMode: routingMode,
          ...(manualModelId.trim() ? { manualModelId: manualModelId.trim() } : {}),
          dailyLimitCents: Number.isFinite(Number(dailyLimit))
            ? Math.max(0, Math.round(Number(dailyLimit)))
            : 5000,
          weeklyLimitCents: Number(weeklyLimit),
          monthlyLimitCents: Number(monthlyLimit),
        },
        headers,
      });
    },
    onSuccess: async () => {
      setStatusMsg("Routing mode and budget limits saved.");
      await invalidate();
    },
  });

  const clearCacheMut = useMutation({
    mutationFn: async () => {
      const headers = await getConsoleAuthHeaders();
      return clearWorkspaceAiCacheFn({ headers });
    },
    onSuccess: async () => {
      setStatusMsg("Workspace AI cache cleared.");
      await invalidate();
    },
  });

  const d = query.data;
  const conn = d?.connection;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">— Trinity Intelligence</p>
          <h2 className="mt-1 font-display text-3xl">
            Model Command Centre <span className="text-primary">· Neokens V2</span>
          </h2>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-primary/50 bg-card px-4 py-3 text-sm">
          {statusMsg}
        </div>
      )}

      <AdminSettingsPanel />
      <IntegrationSetupPanel />
      <TrinityProviderRegistryPanel />
      {/* A. AI Gateway & Connection Wizard */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" />
              <h3 className="font-display text-xl">Neokens AI Gateway</h3>
            </div>
            <span className="rounded-full border border-primary/50 px-3 py-1 font-mono text-[11px] uppercase text-primary">
              {conn?.status.replace(/_/g, " ") ?? "CONFIGURATION REQUIRED"}
            </span>
          </div>

          <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <p>
              <strong>Base URL:</strong> {conn?.baseUrl ?? "https://api.v2.neokens.com/v1"}
            </p>
            <p>
              <strong>API Key:</strong> {conn?.maskedKey ?? "Not set (CONFIGURATION REQUIRED)"}
            </p>
            <p>
              <strong>Available Balance:</strong> {conn?.balanceLabel ?? "Unavailable"}
            </p>
            <p>
              <strong>Models Discovered:</strong> {d?.models.length ?? 0}
            </p>
            <p>
              <strong>Last Connected:</strong> {conn?.lastConnectedAt?.slice(0, 16) ?? "—"}
            </p>
            <p>
              <strong>Last Request:</strong> {conn?.lastRequestAt?.slice(0, 16) ?? "—"}
            </p>
          </div>
          {conn?.balanceReason && (
            <p className="text-[11px] text-muted-foreground">{conn.balanceReason}</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => testMut.mutate(undefined)}
              disabled={testMut.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
            >
              <Zap className="size-3.5" /> Test Connection
            </button>
            <button
              type="button"
              onClick={() => testMut.mutate(undefined)}
              disabled={testMut.isPending}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-xs font-bold uppercase tracking-wider hover:border-primary"
            >
              <RefreshCw className="size-3.5" /> Refresh Models
            </button>
            <button
              type="button"
              onClick={() => setShowRotateHelp((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-xs"
            >
              <KeyRound className="size-3.5" /> Rotate Key
            </button>
            <button
              type="button"
              onClick={() => disconnectMut.mutate()}
              className="rounded-full border border-border px-4 py-2 text-xs text-muted-foreground hover:border-destructive hover:text-destructive"
            >
              Disconnect
            </button>
          </div>

          {showRotateHelp && (
            <div className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
              Update <code>NEOKENS_API_KEY</code> in your server environment secrets, then click{" "}
              <strong>Test Connection</strong>. Keys are never stored in browser code or logged.
            </div>
          )}
        </div>

        {/* 5-Step Connection Wizard */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <p className="eyebrow">— 5-Step Neokens Connection Wizard</p>
          <p className="text-xs text-muted-foreground">
            1. Enter key (session-only test) → 2. Test connection → 3. Sync models → 4. Run tiny
            smoke request → 5. Save <code>NEOKENS_API_KEY</code> in server secrets.
          </p>
          <input
            type="password"
            placeholder="Step 1: Paste Neokens V2 API key to test (never saved in browser)"
            value={wizardKey}
            onChange={(e) => setWizardKey(e.target.value)}
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!wizardKey.trim() || testMut.isPending}
              onClick={() => testMut.mutate(wizardKey.trim())}
              className="rounded-full border border-primary px-4 py-2 text-xs font-bold uppercase text-primary"
            >
              Step 2–3: Test & Sync Models
            </button>
          </div>
          <div className="flex gap-2 pt-2">
            <input
              value={smokeModel}
              onChange={(e) => setSmokeModel(e.target.value)}
              placeholder="Model ID (e.g. gpt-4o-mini)"
              className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={smokeMut.isPending}
              onClick={() => smokeMut.mutate()}
              className="rounded-full bg-primary px-4 py-2 text-xs font-bold uppercase text-primary-foreground"
            >
              Step 4: Run Smoke Test
            </button>
          </div>
        </div>
      </div>

      {/* D & E. Cost & Cache Intelligence */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Today Spend (Est.)</p>
          <p className="mt-2 font-display text-3xl text-primary">
            {formatUsdFromCents(d?.costSummary.todayCents ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Month Spend (Est.)</p>
          <p className="mt-2 font-display text-3xl">
            {formatUsdFromCents(d?.costSummary.monthCents ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="eyebrow">— Cache Entries / Hits</p>
          <p className="mt-2 font-display text-3xl">
            {d?.cacheStats.entries ?? 0} / {d?.cacheStats.totalHits ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 flex flex-col justify-between">
          <div>
            <p className="eyebrow">— Cache Controls</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Saved: {formatUsdFromCents(d?.cacheStats.estimatedSavingsCents ?? 0)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => clearCacheMut.mutate()}
            className="mt-3 inline-flex items-center gap-1.5 self-start rounded-full border border-border px-3 py-1.5 text-xs hover:border-destructive hover:text-destructive"
          >
            <Trash2 className="size-3.5" /> Clear Cache
          </button>
        </div>
      </div>

      {/* C & J. Model Routing & Budget Controls */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cpu className="size-4 text-primary" />
          <h3 className="font-display text-xl">Model Routing & Budget Controls</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-5">
          <select
            value={routingMode}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "economy" || v === "balanced" || v === "premium" || v === "manual") {
                setRoutingMode(v);
              }
            }}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          >
            <option value="economy">ECONOMY (Lowest cost)</option>
            <option value="balanced">BALANCED (Quality + cost)</option>
            <option value="premium">PREMIUM (Highest quality)</option>
            <option value="manual">MANUAL (Owner model)</option>
          </select>
          <input
            placeholder="Manual Model ID"
            value={manualModelId}
            onChange={(e) => setManualModelId(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          />
          <input
            type="number"
            placeholder="Daily limit (cents)"
            value={dailyLimit}
            onChange={(e) => setDailyLimit(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          />
          <input
            type="number"
            placeholder="Weekly limit (cents)"
            value={weeklyLimit}
            onChange={(e) => setWeeklyLimit(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          />
          <input
            type="number"
            placeholder="Monthly limit (cents)"
            value={monthlyLimit}
            onChange={(e) => setMonthlyLimit(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => routingMut.mutate()}
          className="rounded-full bg-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-primary-foreground"
        >
          Save Routing & Budgets
        </button>
      </div>

      {/* B & G. Model Library & 15 Agent Assignments */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Database className="size-4 text-primary" />
            <h3 className="font-display text-xl">Model Library ({d?.models.length ?? 0})</h3>
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {(d?.models ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No models synced yet. Connect Neokens and click Refresh Models.
              </p>
            ) : (
              d?.models.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  <span>{m.model_id}</span>
                  <span className="font-mono text-primary">{m.designation}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-primary" />
            <h3 className="font-display text-xl">
              Agent Model Assignments ({d?.agents.length ?? 15})
            </h3>
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {(d?.agents ?? []).map((a) => (
              <div
                key={a.agent_id}
                className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs"
              >
                <span>{a.display_name}</span>
                <span className="font-mono uppercase text-primary">{a.routing_mode}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* J. Unified Integrations Health & Emergency Spending Stop */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">— Unified Integrations &amp; Safety Controls</p>
            <h3 className="font-display text-xl">Provider Health &amp; Emergency Spending Stop</h3>
          </div>
          <button
            type="button"
            disabled={stopMut.isPending}
            onClick={() => stopMut.mutate(d?.connection.dailyLimitCents !== 0)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider ${
              d?.connection.dailyLimitCents === 0
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "bg-destructive/20 text-destructive border border-destructive/40"
            }`}
          >
            <ShieldAlert className="size-3.5" />
            {d?.connection.dailyLimitCents === 0
              ? "Clear Emergency Stop ($50/day)"
              : "Trigger Emergency Spending Stop"}
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {(d?.integrations ?? []).map((item) => (
            <div
              key={item.provider}
              className="rounded-xl border border-border bg-background p-3 text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono uppercase">{item.provider}</span>
                <span
                  className={
                    item.configured
                      ? "text-emerald-400 font-semibold"
                      : "text-primary font-semibold"
                  }
                >
                  {item.configured ? "READY" : "CONFIG"}
                </span>
              </div>
              {!item.configured && item.missingEnv.length > 0 && (
                <p className="font-mono text-[10px] text-muted-foreground break-all">
                  {item.missingEnv.join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* I. Execution History */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <p className="eyebrow">— Self-Improvement & Optimisation Proposals</p>
        <div className="grid gap-3 md:grid-cols-3">
          {(d?.proposals ?? []).map((prop) => (
            <div
              key={prop.id}
              className="rounded-xl border border-border bg-background p-3 text-xs space-y-1"
            >
              <p className="font-mono uppercase text-primary">{prop.category}</p>
              <p className="font-semibold">{prop.title}</p>
              <p className="text-muted-foreground">{prop.evidence}</p>
              <p className="pt-1 text-foreground/90">{prop.recommendation}</p>
            </div>
          ))}
        </div>
      </div>

      {/* I. Execution History */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <p className="eyebrow">— Execution History (Last 50 Requests)</p>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {(d?.logs ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No AI execution logs recorded yet.</p>
          ) : (
            d?.logs.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
              >
                <span>
                  <strong className="text-primary">{l.model_id}</strong> ({l.provider}) ·{" "}
                  {l.task_category} · {l.routing_mode}
                </span>
                <span className="font-mono text-muted-foreground">
                  {l.input_tokens}+{l.output_tokens} tok · {l.latency_ms}ms ·{" "}
                  {l.cache_hit ? "CACHE HIT" : l.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
