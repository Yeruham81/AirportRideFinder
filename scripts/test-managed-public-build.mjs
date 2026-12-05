// Build and inspect only the public output. Never read or report real secrets.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { fakeManagedSecrets } from "./managed-test-canaries.mjs";
const env={...process.env};
for(const key of Object.keys(env))
  if(/^(PUBLIC_TRANSFER_SEARCH_|TRANSFERISE_|ALPS2ALPS_|GETTRANSFER_|INTUI_|ARF_|VITE_)/.test(key))delete env[key];
Object.assign(env,fakeManagedSecrets,{NITRO_PRESET:"node-server"});
const build=spawnSync(process.execPath,["scripts/build.mjs"],{env,stdio:"inherit"});
if(build.error)throw build.error;
assert.equal(build.status,0,"managed build with fake credentials");
let files=0,bytes=0;
async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    assert.ok(!entry.isSymbolicLink(),"unexpected public symlink: "+path);
    if(entry.isDirectory()){await walk(path);continue;}
    if(!entry.isFile())continue;
    const raw=await readFile(path);
    const content=path.endsWith(".gz")?gunzipSync(raw):path.endsWith(".br")?brotliDecompressSync(raw):raw;
    files++;bytes+=content.length;
    for(const [key,value] of Object.entries(fakeManagedSecrets))
      assert.ok(!content.includes(Buffer.from(value)),"fake credential marker in public asset: "+key+" "+path);
    assert.ok(!/\/(?:\.env(?:\.|$)|rate-limits\.sqlite(?:-|$))/.test(path),"private configuration or quota file in public output");
  }
}
await walk("hostinger-dist/public");
assert.ok(files>0&&bytes>0,"empty public output");
console.log("PASS public build canary scan: "+files+" files, "+bytes+" decoded bytes, zero fake credential markers");
