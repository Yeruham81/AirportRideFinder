// Tests synthetic counters only. Optional absolute private host directory:
// node scripts/test-managed-budget-store.mjs /path/to/private-directory
// Creates and removes an isolated test subdirectory, never a real budget DB.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { openBudgetStore, previewBudgetRules, publicBudgetRules, getTransferBudgetRules, intuiBudgetRules, geocodeBudgetRules, geocodeLookupBudgetRules, validatePrivateBudgetDir } from "./managed-budget-store.mjs";

const run = promisify(execFile);
const script = fileURLToPath(import.meta.url);
const id = "a".repeat(64), id2 = "b".repeat(64);
const now = 1800000000000;

if (process.argv[2] === "--worker") {
  const store = openBudgetStore(process.argv[3]);
  try {
    const results = Array.from({ length: 8 }, () => store.consume(publicBudgetRules(id, "quote"), now));
    console.log(JSON.stringify(results));
  } finally { store.close(); }
} else {
  const root = process.argv[2] ? validatePrivateBudgetDir(process.argv[2]) : realpathSync(tmpdir());
  const dir = mkdtempSync(join(root, "arf-budget-test-"));
  chmodSync(dir, 0o700);
  try {
    // Initialize before concurrent workers; they still open independent connections.
    let store = openBudgetStore(dir);
    store.close();
    const workers = await Promise.all(Array.from({ length: 4 }, () => run(process.execPath, [script, "--worker", dir], { timeout: 20000 })));
    const results = workers.flatMap((worker) => JSON.parse(worker.stdout));
    assert.equal(results.filter((r) => r === "allowed").length, 6);
    assert.equal(results.filter((r) => r === "limited").length, 26);
    console.log("PASS four independent processes share exactly six quote slots");

    store = openBudgetStore(dir);
    try {
      assert.equal(store.consume(publicBudgetRules(id, "quote"), now), "limited");
      // Rejected client calls must not consume the global quota.
      for (let i = 0; i < 14; i++) {
        const other = (i + 1).toString(16).padStart(64, "0");
        assert.equal(store.consume(publicBudgetRules(other, "quote"), now), "allowed");
      }
      assert.equal(store.consume(publicBudgetRules(id2, "places"), now), "limited");
      assert.equal(store.consume(publicBudgetRules(id, "quote"), now + 60000), "allowed");
      console.log("PASS restart persistence, atomic global/client budgets and expiry");

      for (let i = 0; i < 5; i++) assert.equal(store.consume(previewBudgetRules("login"), now), "allowed");
      assert.equal(store.consume(previewBudgetRules("login"), now), "limited");
      for (let i = 0; i < 12; i++) assert.equal(store.consume(previewBudgetRules("search", id), now), "allowed");
      assert.equal(store.consume(previewBudgetRules("search", id), now), "limited");
      assert.equal(store.consume(previewBudgetRules("search", id2), now), "allowed");
      for (let i = 0; i < 40; i++) assert.equal(store.consume(previewBudgetRules("autocomplete", id), now), "allowed");
      assert.equal(store.consume(previewBudgetRules("autocomplete", id), now), "limited");
      assert.equal(store.consume(publicBudgetRules("8.8.8.8", "quote"), now), "unavailable");
      assert.equal(store.consume(previewBudgetRules("search", "raw-session-token"), now), "unavailable");
      assert.equal(store.consume([{ key: "public:global", max: 60, cost: -1, windowMs: 60000 }], now), "unavailable");
      console.log("PASS independent preview budgets and strict opaque key validation");
      for(let i=0;i<3;i++) assert.equal(store.consume(getTransferBudgetRules(),now),"allowed");
      assert.equal(store.consume(getTransferBudgetRules(),now),"limited");
      for(let i=0;i<3;i++) assert.equal(store.consume(intuiBudgetRules(),now),"allowed");
      assert.equal(store.consume(intuiBudgetRules(),now),"limited");
      for(let minute=1;minute<10;minute++) for(let i=0;i<3;i++) assert.equal(store.consume(intuiBudgetRules(),now+minute*60000),"allowed");
      assert.equal(store.consume(intuiBudgetRules(),now+600000),"limited");
      assert.equal(store.consume(intuiBudgetRules(),now+3600000),"allowed");
      for(let i=0;i<12;i++) assert.equal(store.consume(geocodeBudgetRules(),now),"allowed");
      assert.equal(store.consume(geocodeBudgetRules(),now),"limited");
      for(let i=0;i<40;i++) assert.equal(store.consume(geocodeLookupBudgetRules(),now),"allowed");
      assert.equal(store.consume(geocodeLookupBudgetRules(),now),"limited");
      for(let minute=1;minute<10;minute++) for(let i=0;i<3;i++) assert.equal(store.consume(getTransferBudgetRules(),now+minute*60000),"allowed");
      assert.equal(store.consume(getTransferBudgetRules(),now+600000),"limited");
      assert.equal(store.consume(getTransferBudgetRules(),now+3600000),"allowed");
      console.log("PASS separate geocoder lookup/upstream quotas and GetTransfer minute/hour limits");
    } finally { store.close(); }
    assert.equal(store.consume(publicBudgetRules(id, "quote"), now), "unavailable");
    chmodSync(dir, 0o755);
    assert.throws(() => openBudgetStore(dir));
    chmodSync(dir, 0o700);
    const path = join(dir, "rate-limits.sqlite");
    rmSync(path);
    writeFileSync(path, "not a database", { mode: 0o600 });
    assert.throws(() => openBudgetStore(dir));
    rmSync(path);
    symlinkSync(join(dir, "missing-target"), path);
    assert.throws(() => openBudgetStore(dir));
    console.log("PASS unsafe permissions, corruption and symlink failures");
    console.log("Managed budget candidate checks passed; host storage topology still requires confirmation.");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
