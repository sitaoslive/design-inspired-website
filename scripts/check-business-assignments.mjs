// Validate a local, non-secret registry before configuring separate deployments.
// Run on Node 22+: node --experimental-strip-types scripts/check-business-assignments.mjs /path/to/registry.json
import { readFileSync } from "node:fs";
import { checkBusinessAssignments } from "../packages/trinity-core/src/business-assignment.ts";

try {
  if (process.argv.length !== 3) throw new Error("Supply one local registry path");
  const registry = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const fields = [
    "businessId", "role", "environment", "supabaseProjectRef",
    "n8nOrigin", "n8nAccountRef", "deploymentOrigin", "secretNamespace",
  ];
  if (!Array.isArray(registry) || !registry.every((row) =>
    row && typeof row === "object" && Object.keys(row).length === fields.length &&
    fields.every((field) => typeof row[field] === "string")
  )) throw new Error("Registry must contain exactly the non-secret assignment fields");
  const result = checkBusinessAssignments(registry);
  console.log(JSON.stringify(result, null, 2));
  if (!result.eligibleForConnectionCheck) process.exitCode = 1;
} catch {
  console.error("Cannot validate assignments. Check the local file and required non-secret fields.");
  process.exitCode = 1;
}
