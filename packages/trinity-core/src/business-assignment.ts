// Non-secret infrastructure assignments. Factory may store these identifiers,
// never a client's service-role key, n8n token, or private business memory.
export type BusinessRole = "hq" | "art" | "client";
export interface BusinessAssignment {
  businessId: string;
  role: BusinessRole;
  environment: "production" | "staging";
  supabaseProjectRef: string;
  n8nOrigin: string;
  n8nAccountRef: string;
  deploymentOrigin: string;
  secretNamespace: string;
}

function exactHttpsOrigin(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.origin === raw && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function checkBusinessAssignments(assignments: readonly BusinessAssignment[]) {
  const blockers: string[] = [];
  const businessEnvironments = new Set<string>();
  const projects = new Set<string>();
  const n8nAccounts = new Set<string>();
  const deploymentOrigins = new Set<string>();
  const namespaces = new Set<string>();
  const roles = new Map<string, BusinessRole>();
  const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
  for (const item of assignments) {
    const label = item.businessId + "/" + item.environment;
    if (!["hq", "art", "client"].includes(item.role) || !["production", "staging"].includes(item.environment))
      blockers.push(label + ": invalid role or environment");
    const priorRole = roles.get(item.businessId);
    if (!identifier.test(item.businessId) || (priorRole && priorRole !== item.role))
      blockers.push(label + ": inconsistent business identity");
    roles.set(item.businessId, item.role);
    if (businessEnvironments.has(label)) blockers.push(label + ": duplicate assignment");
    businessEnvironments.add(label);
    if (!/^[a-z0-9]{20}$/.test(item.supabaseProjectRef) || projects.has(item.supabaseProjectRef))
      blockers.push(label + ": missing or reused Supabase project");
    projects.add(item.supabaseProjectRef);
    // On a shared n8n host, a separate account/project identity is still mandatory.
    if (!exactHttpsOrigin(item.n8nOrigin) || !identifier.test(item.n8nAccountRef))
      blockers.push(label + ": invalid n8n account identity");
    const account = item.n8nOrigin + "/" + item.n8nAccountRef;
    if (n8nAccounts.has(account)) blockers.push(label + ": reused n8n account");
    n8nAccounts.add(account);
    if (!exactHttpsOrigin(item.deploymentOrigin) || deploymentOrigins.has(item.deploymentOrigin))
      blockers.push(label + ": missing or reused deployment origin");
    deploymentOrigins.add(item.deploymentOrigin);
    if (!identifier.test(item.secretNamespace) || namespaces.has(item.secretNamespace))
      blockers.push(label + ": missing or reused credential namespace");
    namespaces.add(item.secretNamespace);
  }
  const hq = [...roles.values()].filter((role) => role === "hq").length;
  const art = [...roles.values()].filter((role) => role === "art").length;
  if (hq !== 1) blockers.push("Exactly one personal HQ business must be assigned");
  if (art > 1) blockers.push("Only one designated Art business is supported");
  return {
    eligibleForConnectionCheck: blockers.length === 0,
    blockers,
    liveVerified: false as const,
  };
}
