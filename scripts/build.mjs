// Use the standard build command in hPanel without mutating the generated
// static asset bytes after Nitro has recorded their length and ETag.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const vite = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const prepare = fileURLToPath(new URL("./prepare-hostinger-output.mjs", import.meta.url));
const robots = new URL("../public/robots.txt", import.meta.url);
const managed = process.argv.includes("--hostinger") || process.env.NITRO_PRESET === "node-server";
const env = { ...process.env, ...(managed ? { NITRO_PRESET: "node-server" } : {}) };
function run(file, args = []) {
  const child = spawnSync(process.execPath, [file, ...args], { cwd: root, env, stdio: "inherit" });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error("Build command failed: " + (child.signal || child.status));
}
if (managed) {
  const original = readFileSync(robots);
  try {
    if (env.ARF_INDEXING_ENABLED !== "true") {
      writeFileSync(robots, "User-agent: *\nDisallow: /\n");
      console.log("Building locked managed robots.txt before Nitro asset metadata generation.");
    } else {
      console.log("Building approved public robots.txt.");
    }
    run(vite, ["build"]);
  } finally {
    writeFileSync(robots, original);
  }
  run(prepare);
} else {
  run(vite, ["build"]);
}
