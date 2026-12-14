import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getConsoleAuthHeaders } from "@/lib/console-client";
import {
  listHostedAdminFn,
  provisionHostedAgentFn,
  setHostedStateFn,
} from "@/lib/hosted-agent.functions";
import { hostedProfileSchema } from "@/domain/hosted-agent";
import { z } from "zod";

const formSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  business: z.string(),
  objective: z.string(),
  language: z.string(),
  tone: z.string(),
  approvedKnowledge: z.string(),
  turns: z.coerce.number().int().min(1).max(1000),
  days: z.coerce.number().int().min(1).max(90),
});
export function HostedAgentFactoryPanel() {
  const qc = useQueryClient();
  const key = ["hosted-agents-admin"];
  const [error, setError] = useState("");
  const [linkStatus, setLinkStatus] = useState("");
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listHostedAdminFn({ headers: await getConsoleAuthHeaders() }),
  });
  const create = useMutation({
    mutationFn: async (data: {
      email: string;
      name: string;
      profile: z.infer<typeof hostedProfileSchema>;
      turns: number;
      days: number;
    }) => provisionHostedAgentFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const change = useMutation({
    mutationFn: async (data: { id: string; state: "active" | "paused" }) =>
      setHostedStateFn({ data, headers: await getConsoleAuthHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const field = "mt-1 block w-full rounded-lg border border-border bg-background p-2 text-sm";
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
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = formSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
            if (!f.success) {
              setError("Complete all fields.");
              return;
            }
            const { email, name, turns, days, ...raw } = f.data;
            const profile = hostedProfileSchema.safeParse(raw);
            if (!profile.success) {
              setError("Confirm the business facts and configuration.");
              return;
            }
            setError("");
            create.mutate({ email, name, profile: profile.data, turns, days });
          }}
        >
          <label className="text-xs">
            Verified customer email
            <input name="email" type="email" required className={field} />
          </label>
          <label className="text-xs">
            Agent name
            <input name="name" required maxLength={120} className={field} />
          </label>
          <label className="text-xs">
            Business
            <input name="business" required className={field} />
          </label>
          <label className="text-xs">
            Objective
            <select name="objective" className={field}>
              <option value="sales">Sales guidance</option>
              <option value="customer_service">Customer service</option>
              <option value="business_guidance">Business guidance</option>
            </select>
          </label>
          <label className="text-xs">
            Language
            <select name="language" className={field}>
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="bilingual">Bilingual</option>
            </select>
          </label>
          <label className="text-xs">
            Tone
            <input
              name="tone"
              defaultValue="Warm, clear and professional"
              required
              className={field}
            />
          </label>
          <label className="text-xs sm:col-span-2">
            Approved business facts and policies
            <textarea
              name="approvedKnowledge"
              required
              minLength={20}
              maxLength={12000}
              rows={6}
              className={field}
            />
          </label>
          <label className="text-xs">
            Total response attempts
            <input
              name="turns"
              type="number"
              min={1}
              max={1000}
              defaultValue={50}
              className={field}
            />
          </label>
          <label className="text-xs">
            Access days
            <input name="days" type="number" min={1} max={90} defaultValue={30} className={field} />
          </label>
          <button
            type="submit"
            disabled={create.isPending}
            className="rounded-full bg-primary px-4 py-2 text-xs text-primary-foreground"
          >
            Create private draft
          </button>
        </form>
      </details>
      {(error || q.error || create.error || change.error) && (
        <p role="alert" className="text-xs text-destructive">
          {error || q.error?.message || create.error?.message || change.error?.message}
        </p>
      )}
      {create.isSuccess && (
        <p className="text-xs text-primary">
          Draft created. Review the knowledge and customer agreement, then activate access below.
        </p>
      )}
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
