export function reportRuntimeError(error: unknown, context: Record<string, unknown> = {}) {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error("[Trinity Runtime Error]", {
    message: err.message,
    name: err.name,
    context,
  });
}

export function trackClientEvent(eventName: string, payload: Record<string, unknown> = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("trinity:analytics", { detail: { eventName, payload } }));
  }
}
