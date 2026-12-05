// Keep Nitro's complete server/public layout in a visible deployment directory.
// No dependency or runtime configuration is changed; only its location.
import { access, rename, rm, readFile } from "node:fs/promises";

const source = new URL("../.output/", import.meta.url);
const target = new URL("../hostinger-dist/", import.meta.url);
await access(new URL("server/index.mjs", source));
await access(new URL("public/", source));
// Verify the built bytes; never rewrite an asset after Nitro records metadata.
const robots = await readFile(new URL("public/robots.txt", source), "utf8");
const expectedRobots = process.env.ARF_INDEXING_ENABLED === "true"
  ? await readFile(new URL("../public/robots.txt", import.meta.url), "utf8")
  : "User-agent: *\nDisallow: /\n";
if (robots !== expectedRobots) throw new Error("Managed robots.txt was not built correctly.");
await rm(target, { recursive: true, force: true });
await rename(source, target);
await access(new URL("server/index.mjs", target));
await access(new URL("../hostinger-start.js", import.meta.url));
await access(new URL("../hostinger-runtime.js", import.meta.url));
await access(new URL("managed-budget-runtime.mjs", import.meta.url));
await access(new URL("managed-budget-store.mjs", import.meta.url));
console.log("Hostinger output ready: hostinger-dist/; entry: hostinger-start.js");
