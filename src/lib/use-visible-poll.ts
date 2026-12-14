import { useEffect, useRef } from "react";
/** Checks existing jobs only, never starts work. Stop on unmount, hidden tab, or failed check. */
export function useVisiblePoll(
  enabled: boolean,
  task: () => Promise<void>,
  onError: () => void,
  intervalMs = 30000,
) {
  const taskRef = useRef(task),
    errorRef = useRef(onError);
  useEffect(() => {
    taskRef.current = task;
    errorRef.current = onError;
  }, [task, onError]);
  useEffect(() => {
    if (!enabled) return;
    let active = true,
      busy = false;
    const tick = async () => {
      if (!active || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        await taskRef.current();
      } catch {
        if (active) errorRef.current();
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void tick(), intervalMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [enabled, intervalMs]);
}
