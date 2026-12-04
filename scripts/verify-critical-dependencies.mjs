import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const [name, version] of Object.entries({"cross-spawn":"7.1.0","shell-quote":"1.11.0"})) {
  const installed = JSON.parse(readFileSync("node_modules/"+name+"/package.json","utf8"));
  assert.equal(installed.version, version, name);
  console.log("PASS installed", name, installed.version);
}
