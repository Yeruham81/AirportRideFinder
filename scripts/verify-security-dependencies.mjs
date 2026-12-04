import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
for (const [name, version] of Object.entries({"cross-spawn":"7.1.0","shell-quote":"1.11.0","js-yaml":"4.3.2","nanoid":"3.3.18","source-map-js":"1.2.2","seroval":"1.6.11","vite":"8.1.6","launch-editor":"2.14.2","zod":"4.6.7"})) {
  const installed = JSON.parse(readFileSync("node_modules/"+name+"/package.json","utf8"));
  assert.equal(installed.version, version, name);
  console.log("PASS installed", name, installed.version);
}
const schema=z.object({query:z.string().trim().min(2).max(100),passengers:z.number().int().min(1).max(16),currency:z.enum(["EUR","GBP","USD"])}).strict();
const valid={query:" Airport ",passengers:2,currency:"EUR"};
assert.deepEqual(schema.parse(valid),{...valid,query:"Airport"});
for(const bad of [{...valid,passengers:0},{...valid,passengers:17},{...valid,passengers:2.5},{...valid,passengers:"2"},{...valid,query:"a"},{...valid,query:"a".repeat(101)},{...valid,currency:"XYZ"},{...valid,extra:true}]) assert.equal(schema.safeParse(bad).success,false);
assert.equal(z.coerce.number().int().parse("2"),2);
console.log("PASS Zod basic input boundaries and strict object contracts");
