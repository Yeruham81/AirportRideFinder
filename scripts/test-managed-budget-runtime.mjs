import assert from "node:assert/strict";
import { mkdtempSync, chmodSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createManagedBudgetBridge } from "./managed-budget-runtime.mjs";

const dir = mkdtempSync(join(realpathSync(tmpdir()), "arf-runtime-test-"));
chmodSync(dir, 0o700);
const secret = "f".repeat(64), id = "a".repeat(64), session = "1800000000." + "b".repeat(32) + "." + "c".repeat(64);
const now = 1799999000000;
let first, second;
try {
  const originalWarn = console.warn;
  const messages = [];
  console.warn = (message) => messages.push(message);
  try {
    assert.equal(createManagedBudgetBridge(undefined, secret).publicBudget(id, "quote", now), false);
    const missing = createManagedBudgetBridge(join(dir, "missing-private-dir"), secret);
    assert.equal(missing.publicBudget(id, "places", now), false);
    assert.equal(missing.publicBudget(id, "places", now), false);
    assert.equal(createManagedBudgetBridge(dir, "weak").publicBudget(id, "places", now), false);
    assert.deepEqual(messages, ["[ARF budget] missing_directory", "[ARF budget] directory_missing", "[ARF budget] invalid_secret"]);
    assert.ok(!messages.join(" ").includes(dir));
  } finally { console.warn = originalWarn; }
  assert.equal(createManagedBudgetBridge(dir, "weak").previewBudget("login", undefined, now), false);
  first = createManagedBudgetBridge(dir, secret);
  second = createManagedBudgetBridge(dir, secret);
  for (let i = 0; i < 6; i++) assert.equal((i % 2 ? first : second).publicBudget(id, "quote", now), true);
  assert.equal(second.publicBudget(id, "quote", now), false);
  for (let i = 0; i < 12; i++) assert.equal((i % 2 ? first : second).previewBudget("search", session, now), true);
  assert.equal(first.previewBudget("search", session, now), false);
  assert.equal(first.previewBudget("search", "raw-token", now), false);
  // Check opaque preview keys before advancing the synthetic clock past their TTL.
  const db = new DatabaseSync(join(dir, "rate-limits.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT key FROM budgets").all();
    assert.ok(rows.some(({key}) => /^preview:search:[a-f0-9]{64}$/.test(key)));
    assert.ok(!JSON.stringify(rows).includes(session));
  } finally { db.close(); }
  for (let minute = 0; minute < 7; minute++) {
    const count = minute === 6 ? 8 : 12;
    for (let i = 0; i < count; i++) assert.equal((i % 2 ? first : second).geocodeBudget(now + minute * 60000), true);
    assert.equal(first.geocodeBudget(now + minute * 60000), false);
  }
  first.close(); second.close();
  first = createManagedBudgetBridge(dir, secret);
  assert.equal(first.geocodeBudget(now + 7 * 60000), false);
  assert.equal(first.geocodeBudget(now + 3600000), true);
  first.close();
  const expiredDb = new DatabaseSync(join(dir, "rate-limits.sqlite"), { readOnly: true });
  try {
    const rows = expiredDb.prepare("SELECT key FROM budgets").all();
    assert.ok(!rows.some(({key}) => key.startsWith("preview:search:")));
  } finally { expiredDb.close(); }
  console.log("PASS managed runtime bridge: shared budgets, opaque preview keys, fail-closed configuration");
} finally { first?.close(); second?.close(); rmSync(dir, { recursive: true, force: true }); }
