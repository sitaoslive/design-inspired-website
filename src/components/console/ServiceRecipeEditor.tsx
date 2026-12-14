import {
  serviceRoles,
  suggestedServiceWorkflow,
  type ServiceWorkflowStep,
} from "@/domain/service-workflow";
export function ServiceRecipeEditor({
  steps,
  onChange,
}: {
  steps: ServiceWorkflowStep[];
  onChange: (steps: ServiceWorkflowStep[]) => void;
}) {
  const patch = (i: number, change: Partial<ServiceWorkflowStep>) =>
    onChange(steps.map((s, j) => (i === j ? { ...s, ...change } : s)));
  const field = "w-full rounded-lg border border-border bg-background p-2 text-xs";
  return (
    <div className="sm:col-span-2 space-y-2 rounded-lg border border-border p-3">
      <h4 className="font-semibold">Production recipe</h4>
      <p className="text-xs">
        Build an ordered checklist with estimated time, responsibility and actual file requirements.
        New proposals retain the recipe. Existing agreements stay unchanged.
      </p>
      {!steps.length && (
        <button
          type="button"
          onClick={() => onChange(suggestedServiceWorkflow.map((s) => ({ ...s })))}
          className="text-xs underline"
        >
          Load starter workflow
        </button>
      )}
      {steps.map((s, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex justify-between">
            <strong className="text-xs">Step {i + 1}</strong>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={i === 0}
                onClick={() => {
                  const next = [...steps];
                  [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
                  onChange(next);
                }}
                className="text-xs underline"
              >
                Move up
              </button>
              <button
                type="button"
                onClick={() => onChange(steps.filter((_, j) => j !== i))}
                className="text-xs text-destructive"
              >
                Remove
              </button>
            </div>
          </div>
          <label className="block text-xs">
            Title
            <input
              required
              maxLength={160}
              value={s.title}
              onChange={(e) => patch(i, { title: e.target.value })}
              className={field}
            />
          </label>
          <label className="block text-xs">
            Role
            <select
              value={s.role}
              onChange={(e) => {
                const role = serviceRoles.find((value) => value === e.target.value);
                if (role) patch(i, { role });
              }}
              className={field}
            >
              {serviceRoles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs">
            Estimated minutes
            <input
              type="number"
              min={1}
              max={10080}
              required
              value={s.minutes}
              onChange={(e) => patch(i, { minutes: Number(e.target.value) })}
              className={field}
            />
          </label>
          <label className="block text-xs">
            Completion instructions
            <textarea
              required
              maxLength={1000}
              rows={2}
              value={s.instructions}
              onChange={(e) => patch(i, { instructions: e.target.value })}
              className={field}
            />
          </label>
          <label className="block text-xs">
            Required file (exact included deliverable title, optional)
            <input
              value={s.deliverable ?? ""}
              onChange={(e) => patch(i, { deliverable: e.target.value || null })}
              className={field}
            />
          </label>
        </div>
      ))}
      <button
        type="button"
        disabled={steps.length >= 20}
        onClick={() =>
          onChange([
            ...steps,
            { title: "", role: "production", minutes: 30, instructions: "", deliverable: null },
          ])
        }
        className="rounded-full border border-primary px-3 py-2 text-xs"
      >
        Add production step
      </button>
      <p className="text-xs">Estimated total: {steps.reduce((a, s) => a + s.minutes, 0)} minutes</p>
    </div>
  );
}
