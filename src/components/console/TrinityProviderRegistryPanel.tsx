import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  getTrinityProviderRegistryFn,
  saveTrinityProviderModelFn,
} from "@/lib/trinity-provider.functions";
import {
  isRegistryProvider,
  REGISTRY_PROVIDERS,
  type RegistryProvider,
} from "@/domain/registry-provider";

const designations = ["preferred", "premium", "economy", "backup", "restricted", "none"] as const;
type Designation = (typeof designations)[number];
function isDesignation(value: string): value is Designation {
  return designations.some((item) => item === value);
}

export function TrinityProviderRegistryPanel() {
  const qc = useQueryClient();
  const key = ["trinity-provider-registry"];
  const [provider, setProvider] = useState<RegistryProvider>("neokens");
  const [modelId, setModelId] = useState("");
  const [name, setName] = useState("");
  const [designation, setDesignation] = useState<Designation>("preferred");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [source, setSource] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [structured, setStructured] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => getTrinityProviderRegistryFn({ headers: await getConsoleAuthHeaders() }),
  });
  const save = useMutation({
    mutationFn: async () =>
      saveTrinityProviderModelFn({
        headers: await getConsoleAuthHeaders(),
        data: {
          provider,
          modelId,
          displayName: name || modelId,
          designation,
          inputPriceCents: Math.round(Number(input) * 100),
          outputPriceCents: Math.round(Number(output) * 100),
          pricingSource: source,
          enabled,
          supportsStructuredOutput: structured,
        },
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ["console-model-command-centre"] }),
      ]);
    },
  });
  const valid =
    modelId.trim() &&
    input.trim() &&
    output.trim() &&
    source.trim().length >= 3 &&
    Number.isFinite(Number(input)) &&
    Number(input) >= 0 &&
    Number.isFinite(Number(output)) &&
    Number(output) >= 0;

  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-5">
      <div>
        <p className="eyebrow">— Provider intelligence</p>
        <h3 className="font-display text-xl">TRINITY multi-provider registry</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Register the same model with different providers, configure owner-verified pricing, and
          monitor persistent circuit health. Keys stay in server secrets.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(query.data?.providers ?? []).map((p) => (
          <span key={p.provider} className="rounded-full border border-border px-3 py-1 text-xs">
            {p.provider}: {p.configured ? "Credentials configured" : "Setup required"}
          </span>
        ))}
      </div>
      {query.isError && (
        <p role="alert" className="text-xs text-destructive">
          {query.error.message}
        </p>
      )}
      <form
        className="grid gap-3 md:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <label className="space-y-1 text-xs">
          Provider
          <select
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={provider}
            onChange={(e) => {
              if (isRegistryProvider(e.target.value)) setProvider(e.target.value);
            }}
          >
            {REGISTRY_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          Exact provider model ID
          <input
            required
            maxLength={200}
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          Display name
          <input
            maxLength={200}
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          Input USD / 1M tokens
          <input
            required
            type="number"
            min="0"
            step="0.01"
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          Output USD / 1M tokens
          <input
            required
            type="number"
            min="0"
            step="0.01"
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          Routing designation
          <select
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={designation}
            onChange={(e) => {
              if (isDesignation(e.target.value)) setDesignation(e.target.value);
            }}
          >
            {designations.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs md:col-span-3">
          Pricing evidence / provider source
          <input
            required
            maxLength={500}
            className="block w-full rounded-lg border border-border bg-background p-2"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
          Enabled
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={structured}
            onChange={(e) => setStructured(e.target.checked)}
          />{" "}
          Verified structured output support
        </label>
        <button
          type="submit"
          disabled={!valid || save.isPending}
          className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-40"
        >
          {save.isPending ? "Saving…" : "Save model route"}
        </button>
      </form>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-xs text-primary">
          Model route saved.
        </p>
      )}
      <div className="max-h-72 space-y-2 overflow-y-auto">
        {(query.data?.models ?? []).map((m) => {
          const health = query.data?.health.find(
            (h) => h.provider === m.provider && h.modelId === m.modelId,
          );
          return (
            <div
              key={JSON.stringify([m.provider, m.modelId])}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
            >
              <div className="min-w-0">
                <p className="break-words font-medium">
                  {m.provider} · {m.displayName}
                </p>
                <p className="text-muted-foreground">
                  {m.designation} · {m.enabled ? "Enabled" : "Disabled"} ·{" "}
                  {m.inputPriceCents === null || m.outputPriceCents === null
                    ? "Pricing unverified"
                    : `$${(m.inputPriceCents / 100).toFixed(2)} / $${(m.outputPriceCents / 100).toFixed(2)} per 1M`}
                </p>
                {health && (
                  <p className="text-muted-foreground">
                    Success: {health.successes} · Failure: {health.failures} ·{" "}
                    {health.coolingDown ? "Cooling down" : "Available to route"}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="rounded-full border border-border px-3 py-1 text-primary"
                onClick={() => {
                  if (!isRegistryProvider(m.provider)) return;
                  setProvider(m.provider);
                  setModelId(m.modelId);
                  setName(m.displayName);
                  setDesignation(isDesignation(m.designation) ? m.designation : "none");
                  setInput(m.inputPriceCents === null ? "" : String(m.inputPriceCents / 100));
                  setOutput(m.outputPriceCents === null ? "" : String(m.outputPriceCents / 100));
                  setSource(m.pricingSource);
                  setEnabled(m.enabled);
                  setStructured(m.supportsStructuredOutput);
                }}
              >
                Edit
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
