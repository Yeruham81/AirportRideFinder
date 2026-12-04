import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const [name, version] of Object.entries({"cross-spawn":"7.1.0","shell-quote":"1.11.0","js-yaml":"4.3.2","nanoid":"3.3.18","source-map-js":"1.2.2","seroval":"1.6.11","vite":"8.1.6","launch-editor":"2.14.2"})) {
  const installed = JSON.parse(readFileSync("node_modules/"+name+"/package.json","utf8"));
  assert.equal(installed.version, version, name);
  console.log("PASS installed", name, installed.version);
}
