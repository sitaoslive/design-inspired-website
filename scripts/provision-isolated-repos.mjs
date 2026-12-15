// Run with Node.js and authenticated GitHub CLI. No source code or secrets are copied.
import { spawnSync } from "node:child_process";

const owner = "trinityaishop";
const targets = ["trinity-hq", "trinity-art", "trinity-factory"];
const apply = process.argv.includes("--apply");
if (process.argv.slice(2).some((arg) => arg !== "--apply")) {
  throw new Error("Only --apply is supported");
}
function gh(args, allowFailure = false) {
  const result = spawnSync("gh", args, {
    encoding: "utf8",
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  });
  if (result.error) throw new Error("GitHub CLI unavailable");
  if (result.status !== 0 && !allowFailure) {
    throw new Error("GitHub operation failed: " + args.slice(0, 2).join(" "));
  }
  return result;
}
const login = gh(["api", "user", "--jq", ".login"]).stdout.trim();
if (login !== owner) throw new Error("Authenticate as " + owner + " before provisioning");
const states = targets.map((name) => {
  const fullName = owner + "/" + name;
  const response = gh(["api", "repos/" + fullName, "--jq", ".visibility"], true);
  if (response.status === 0) {
    if (response.stdout.trim() !== "private") throw new Error(fullName + " is not private");
    return { fullName, exists: true };
  }
  if (!/HTTP 404\b/.test(response.stderr)) throw new Error("Cannot verify " + fullName);
  return { fullName, exists: false };
});
for (const state of states) {
  if (state.exists) {
    console.log("Verified private: " + state.fullName);
  } else if (!apply) {
    console.log("Would create private: " + state.fullName);
  } else {
    gh(["repo", "create", state.fullName, "--private"]);
    const visibility = gh(["api", "repos/" + state.fullName, "--jq", ".visibility"]).stdout.trim();
    if (visibility !== "private") throw new Error("Privacy verification failed: " + state.fullName);
    console.log("Created and verified private: " + state.fullName);
  }
}
console.log(apply ? "Provisioning complete; no code, database or deployment migrated." : "Dry run only; use --apply to create missing repositories.");
