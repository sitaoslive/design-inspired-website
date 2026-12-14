import { Activity, CheckCircle2, CircleAlert, MessageSquareText, Sparkles } from "lucide-react";
import type { CustomerBusinessActivity } from "@/domain/customer-business";

export function BusinessActivityPanel({ activity }: { activity: CustomerBusinessActivity[] }) {
  return (
    <section className="rounded-3xl border border-border bg-card p-6 md:p-8">
      <div className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Activity className="size-5" />
        </div>
        <div>
          <p className="eyebrow">— Business timeline</p>
          <h1 className="mt-1 font-display text-4xl md:text-5xl">Everything in motion.</h1>
        </div>
      </div>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        A clear record of what Trinity and you have changed, prepared or requested. External actions
        are never reported as completed without verified confirmation.
      </p>
      {activity.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-border p-8 text-center">
          <Sparkles className="mx-auto size-6 text-primary" />
          <p className="mt-3 font-semibold">Your activity starts here.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Ask MUSE to plan a priority or update your business profile.
          </p>
        </div>
      ) : (
        <div className="mt-8 space-y-0">
          {activity.map((item, index) => (
            <article key={item.id} className="relative flex gap-4 pb-6">
              {index < activity.length - 1 && (
                <span
                  className="absolute left-4 top-9 h-[calc(100%-1.5rem)] w-px bg-border"
                  aria-hidden
                />
              )}
              <div className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-background text-primary">
                {item.eventType.includes("approval") || item.eventType.includes("authorised") ? (
                  <CircleAlert className="size-4" />
                ) : item.eventType.includes("task") || item.eventType.includes("goal") ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <MessageSquareText className="size-4" />
                )}
              </div>
              <div className="min-w-0 flex-1 border-b border-border pb-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold">{item.title}</h2>
                  <time className="text-[10px] text-muted-foreground">
                    {item.createdAt ? new Date(item.createdAt).toLocaleString() : "Recently"}
                  </time>
                </div>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.summary}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
