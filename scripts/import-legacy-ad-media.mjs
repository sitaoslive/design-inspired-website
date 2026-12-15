import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const manifest = JSON.parse(await readFile(new URL("../src/domain/legacy-ad-media.json", import.meta.url), "utf8"));
const output = new URL("../public/trinity-ad/", import.meta.url);
const verifyOnly = process.argv.includes("--verify");
if (process.argv.slice(2).some((arg) => arg !== "--verify")) throw new Error("Use --verify or no arguments");
const root = new URL("../", output);
const origin = verifyOnly ? null : new URL(process.env.TRINITY_AD_SOURCE_ORIGIN ?? "");
if (origin && (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)) throw new Error("Set the verified original Ad HTTPS origin without a path");
const staged = new URL(".trinity-ad-stage-" + randomUUID() + "/", root);
function checkName(name) {
  if (!/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(webp|mp4)$/.test(name)) throw new Error("Invalid asset name");
}
try {
  for (const [name, entry] of Object.entries(manifest)) {
    checkName(name);
    const destination = new URL(name, verifyOnly ? output : staged);
    if (verifyOnly) {
      if ((await stat(destination)).size !== entry.bytes) throw new Error("Asset size mismatch: " + name);
      continue;
    }
    if (!/^\/__l5e\/assets-v1\/[a-f0-9-]+\/[^/?#]+$/.test(entry.path)) throw new Error("Invalid source path");
    const response = await fetch(new URL(entry.path, origin), { redirect: "error", signal: AbortSignal.timeout(120000) });
    if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== entry.mediaType || !response.body) throw new Error("Asset unavailable or wrong media type: " + name);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > entry.bytes) throw new Error("Asset exceeds recorded size: " + name);
      chunks.push(chunk);
    }
    if (length !== entry.bytes) throw new Error("Asset size mismatch: " + name);
    await mkdir(new URL(".", destination), { recursive: true });
    await writeFile(destination, Buffer.concat(chunks));
  }
  if (!verifyOnly) {
    // Do not overwrite an existing reviewed asset collection.
    try { await stat(output); throw new Error("Destination already exists; review before replacing"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    await rename(staged, output);
  }
  console.log("Verified " + Object.keys(manifest).length + " original Ad media files by recorded size.");
} finally {
  if (!verifyOnly) await rm(staged, { recursive: true, force: true });
}
