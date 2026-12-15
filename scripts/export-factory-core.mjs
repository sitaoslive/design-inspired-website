// Export only the reviewed dependency-free Factory package, not HQ data or Git history.
// Run in a clean source checkout: node scripts/export-factory-core.mjs <new-directory>
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { createHash } from "node:crypto";

const sourcePaths = [
  "package.json",
  "README.md",
  "src/index.ts",
  "src/checkout-economics.ts",
  "src/negotiated-quote-policy.ts",
  "src/independent-release.ts",
  "src/business-assignment.ts",
  "tests/core.test.mjs",
];
function git(args) {
  const r = spawnSync("git", args, { encoding: null, maxBuffer: 4 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error("Git source verification failed");
  return r.stdout;
}
if (process.argv.length !== 3 || !process.argv[2]) throw new Error("Provide a new export directory");
const destination = resolve(process.argv[2]);
if (existsSync(destination)) throw new Error("Destination already exists; refusing overwrite");
const revision = git(["rev-parse", "HEAD"]).toString().trim();
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Invalid source revision");
if (git(["status", "--porcelain", "--untracked-files=no"]).length)
  throw new Error("Commit or review tracked changes before export");

const provenance = {};
mkdirSync(destination);
try {
  for (const name of sourcePaths) {
    const contents = git(["show", revision + ":packages/trinity-core/" + name]);
    const target = join(destination, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents, { flag: "wx" });
    provenance[name] = createHash("sha256").update(contents).digest("hex");
  }
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "tests/core.test.mjs"], {
    cwd: destination, stdio: "inherit",
  });
  if (result.error || result.status !== 0) throw new Error("Factory package regression failed");
  writeFileSync(join(destination, "source-provenance.json"), JSON.stringify({
    sourceRevision: revision, files: provenance, tested: true,
  }, null, 2) + "\n", { flag: "wx" });
  console.log("Exported tested Factory core. No repository push or external configuration performed.");
} catch (error) {
  // This directory was created by this invocation; never remove an existing checkout.
  rmSync(destination, { recursive: true, force: true });
  throw error;
}
