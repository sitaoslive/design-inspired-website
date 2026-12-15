export const TRINITY_ASSISTANT_NAME = "TRINITY";

export function trinityMessageRole(role: unknown): "owner" | "trinity" {
  if (role === "owner") return "owner";
  if (role === "muse" || role === "trinity") return "trinity";
  throw new Error("Unrecognized TRINITY conversation role");
}

export function isTrinityOwner(input: {
  role: string;
  userId: string;
  configuredOwner: string | undefined;
  workspaceId: string;
  verifiedWorkspace: string | null;
}): boolean {
  return Boolean(
    input.role === "owner" &&
    input.configuredOwner &&
    input.userId === input.configuredOwner &&
    input.workspaceId &&
    input.verifiedWorkspace === input.workspaceId,
  );
}
