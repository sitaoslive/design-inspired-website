// Pure release-manifest validation; no credentials are accepted or stored.
export type AppRole = "hq" | "art" | "factory";
export interface AppRelease {
  role: AppRole;
  repository: string;
  visibility: "private" | "public" | "unknown";
  productionProjectRef: string;
  stagingProjectRef: string;
  productionOrigin: string;
  stagingOrigin: string;
  revision: string;
  sharedEngineVersion: string;
  checks: {
    build: boolean;
    isolation: boolean;
    migrations: boolean;
    sandbox: boolean;
    rollback: boolean;
  };
}

const expectedRepos: Record<AppRole, string> = {
  hq: "trinityaishop/trinity-hq",
  art: "trinityaishop/trinity-art",
  factory: "trinityaishop/trinity-factory",
};

function isOrigin(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.origin === raw && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function checkIndependentReleases(apps: readonly AppRelease[]) {
  const blockers: string[] = [];
  const projects = new Set<string>();
  const origins = new Set<string>();
  for (const role of ["hq", "art", "factory"] as const) {
    const candidates = apps.filter((a) => a.role === role);
    if (candidates.length !== 1) {
      blockers.push(role + ": exactly one release required");
      continue;
    }
    const app = candidates[0];
    if (!app) continue;
    if (app.repository !== expectedRepos[role] || app.visibility !== "private")
      blockers.push(role + ": private repository not verified");
    if (!/^[a-f0-9]{40}$/.test(app.revision)) blockers.push(role + ": invalid revision");
    if (!/^\d+\.\d+\.\d+$/.test(app.sharedEngineVersion))
      blockers.push(role + ": shared engine must use an exact stable version");
    for (const project of [app.productionProjectRef, app.stagingProjectRef]) {
      if (!/^[a-z0-9]{20}$/.test(project) || projects.has(project))
        blockers.push(role + ": missing or reused database");
      projects.add(project);
    }
    for (const origin of [app.productionOrigin, app.stagingOrigin]) {
      if (!isOrigin(origin) || origins.has(origin)) blockers.push(role + ": missing or reused origin");
      origins.add(origin);
    }
    for (const check of ["build", "isolation", "migrations", "sandbox", "rollback"] as const) {
      if (app.checks[check] !== true) blockers.push(role + ": missing " + check + " evidence");
    }
  }
  if (apps.length !== 3) blockers.push("Exactly three application releases required");
  // This validates supplied evidence fields only. It does not independently verify a deployment.
  return { eligibleForReview: blockers.length === 0, blockers, liveVerified: false as const };
}
