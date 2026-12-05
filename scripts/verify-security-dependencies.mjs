import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { z } from "zod";
for (const [name, version] of Object.entries({"cross-spawn":"7.1.2","shell-quote":"1.11.0","js-yaml":"4.3.2","nanoid":"3.3.18","source-map-js":"1.2.2","seroval":"1.6.11","vite":"8.1.6","launch-editor":"2.14.2","zod":"4.6.7"})) {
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

// Keep the two brace-expansion major versions resolved by their actual consumers.
const root=createRequire(resolve("package.json"));
const eslintRequire=createRequire(root.resolve("eslint/package.json"));
const tsRequire=createRequire(root.resolve("@typescript-eslint/typescript-estree/package.json"));
const oldMatch=createRequire(eslintRequire.resolve("minimatch/package.json"));
const newMatch=createRequire(tsRequire.resolve("minimatch/package.json"));
for(const [req,name,version] of [[root,"ws","8.23.0"],[oldMatch,"brace-expansion","1.1.21"],[newMatch,"brace-expansion","5.0.12"]]) {
  const file=req.resolve(name+"/package.json");
  assert.equal(JSON.parse(readFileSync(file,"utf8")).version,version);
  console.log("PASS resolved",name,version);
}

// The Vitest internal packages are released in lockstep.
for(const name of ["vitest","@vitest/expect","@vitest/mocker","@vitest/pretty-format","@vitest/runner","@vitest/snapshot","@vitest/spy","@vitest/utils"]) {
  assert.equal(JSON.parse(readFileSync("node_modules/"+name+"/package.json","utf8")).version,"4.1.12");
  console.log("PASS installed",name,"4.1.12");
}

// TypeScript ESLint family and actual minimatch resolution must match both locks.
for(const name of ["typescript-eslint","@typescript-eslint/eslint-plugin","@typescript-eslint/parser","@typescript-eslint/project-service","@typescript-eslint/scope-manager","@typescript-eslint/tsconfig-utils","@typescript-eslint/type-utils","@typescript-eslint/types","@typescript-eslint/typescript-estree","@typescript-eslint/utils","@typescript-eslint/visitor-keys"]) {
  assert.equal(JSON.parse(readFileSync(root.resolve(name+"/package.json"),"utf8")).version,"8.73.0",name);
  console.log("PASS installed",name,"8.73.0");
}
assert.equal(JSON.parse(readFileSync(eslintRequire.resolve("minimatch/package.json"),"utf8")).version,"3.1.5");
assert.equal(JSON.parse(readFileSync(tsRequire.resolve("minimatch/package.json"),"utf8")).version,"11.0.10");
assert.equal(JSON.parse(readFileSync(resolve("node_modules/@isaacs/nonrecursive-glob-match/package.json"),"utf8")).version,"1.1.0");
console.log("PASS both minimatch branches and new glob dependency");
