// Keep Nitro's complete server/public layout in a visible deployment directory.
// No dependency or runtime configuration is changed; only its location.
import { access, rename, rm } from "node:fs/promises";

// The ordinary build also runs this script, but only the Node target is relocated.
if (process.argv.includes("--if-node") && process.env.NITRO_PRESET !== "node-server") {
  console.log("Non-Node target: keeping the default Nitro output.");
  process.exit(0);
}

const source = new URL("../.output/", import.meta.url);
const target = new URL("../hostinger-dist/", import.meta.url);
await access(new URL("server/index.mjs", source));
await access(new URL("public/", source));
await rm(target, { recursive: true, force: true });
await rename(source, target);
await access(new URL("server/index.mjs", target));
await access(new URL("../hostinger-start.js", import.meta.url));
console.log("Hostinger output ready: hostinger-dist/; entry: hostinger-start.js");
