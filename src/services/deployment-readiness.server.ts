import {
  REQUIRED_RUNTIME_TABLES,
  isDedicatedHqWorkspace,
  verifyDeploymentTarget,
} from "@/domain/deployment-readiness";
import { getConsoleAdminClient } from "./supabase-console.server";

export function deploymentTarget() {
  return verifyDeploymentTarget(
    process.env["TRINITY_EXPECTED_SUPABASE_PROJECT_REF"],
    process.env["SUPABASE_URL"],
    process.env["VITE_SUPABASE_URL"],
  );
}

export async function checkDeploymentReadiness() {
  const target = deploymentTarget();
  // Never probe a database until its configured identity is explicitly confirmed.
  if (!target.ok)
    return { ready: false, target, database: "target_mismatch", tables: [], hq: false };
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) return { ready: false, target, database: "owner_missing", tables: [], hq: false };
  try {
    const db = getConsoleAdminClient();
    const tables = await Promise.all(
      REQUIRED_RUNTIME_TABLES.map(async (table) => {
        const result = await db.from(table).select("*", { head: true }).limit(1);
        return { table, accessible: !result.error };
      }),
    );
    const binding = await db
      .from("trinity_hq_binding")
      .select("workspace_id")
      .eq("owner_user_id", owner)
      .maybeSingle();
    const membership = binding.data?.workspace_id
      ? await db
          .from("workspace_members")
          .select("role")
          .eq("workspace_id", binding.data.workspace_id)
          .eq("user_id", owner)
          .eq("role", "owner")
          .maybeSingle()
      : null;
    const hq = !binding.error && !membership?.error && membership?.data?.role === "owner";
    const workspaces = await db.from("workspaces").select("id").limit(2);
    const isolated =
      !workspaces.error &&
      isDedicatedHqWorkspace(binding.data?.workspace_id, workspaces.data);
    const ready = tables.every((table) => table.accessible) && hq && isolated;
    return {
      ready,
      target,
      database: ready ? "schema_accessible" : "schema_or_hq_incomplete",
      tables,
      hq,
      isolated,
    };
  } catch {
    return { ready: false, target, database: "unavailable", tables: [], hq: false };
  }
}
