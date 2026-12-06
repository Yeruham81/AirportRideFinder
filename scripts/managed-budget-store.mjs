// Node 24 only. Durable managed-host budget store.
// Valid only on a verified local filesystem shared by every app process.
import { DatabaseSync } from "node:sqlite";
import { closeSync, lstatSync, openSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";

const MAX_ROWS = 4096;
const MAX_PAGES = 4096;
const KEY = /^(?:public:global|geocode:minute|geocode:hour|geocode:lookup|gettransfer:minute|gettransfer:hour|intui:minute|intui:hour|preview:login:global|preview:(?:search|autocomplete):global|public:(?:places|quote):[a-f0-9]{64}|preview:(?:search|autocomplete):[a-f0-9]{64})$/;

function budgetFailure(reason) {
  return Object.assign(new Error("Budget storage unavailable"), { arfBudgetReason: reason });
}
export function validatePrivateBudgetDir(directory) {
  if (typeof directory !== "string" || !isAbsolute(directory)) throw budgetFailure("directory_not_absolute");
  const dir = resolve(directory);
  let actual;
  try { actual = realpathSync(dir); } catch { throw budgetFailure("directory_missing"); }
  if (actual !== dir) throw budgetFailure("directory_symlink");
  if (dir.split(sep).some((part) => ["public_html", "public", "hbuilds", "hostinger-dist", "node_modules", ".output"].includes(part.toLowerCase())))
    throw budgetFailure("directory_location");
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid()))
    throw budgetFailure("directory_permissions");
  return dir;
}

export function openBudgetStore(directory) {
  const dir = validatePrivateBudgetDir(directory);
  const path = join(dir, "rate-limits.sqlite");
  try {
    closeSync(openSync(path, "ax", 0o600));
  } catch (error) {
    if (error?.code !== "EEXIST") throw budgetFailure("database_open");
  }
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid()))
    throw budgetFailure("database_permissions");
  let db;
  try { db = new DatabaseSync(path, { timeout: 500 }); } catch { throw budgetFailure("database_open"); }
  try {
    const journal = db.prepare("PRAGMA journal_mode = DELETE").get();
    if (journal?.journal_mode !== "delete") throw new Error("Rollback journal unavailable");
    db.exec("PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF");
    const pages = db.prepare("PRAGMA max_page_count = 4096").get();
    if (Number(pages?.max_page_count) > MAX_PAGES) throw new Error("Database size limit exceeded");
    db.exec("CREATE TABLE IF NOT EXISTS budgets (key TEXT PRIMARY KEY, count INTEGER NOT NULL CHECK(count >= 0), until INTEGER NOT NULL) STRICT; CREATE INDEX IF NOT EXISTS budgets_expiry ON budgets(until)");
    // Remove only the retired synthetic counter, never real quotas.
    db.prepare("DELETE FROM budgets WHERE key = ?").run("probe:global");
  } catch (error) {
    db.close();
    throw budgetFailure("database_setup");
  }
  const read = db.prepare("SELECT count, until FROM budgets WHERE key = ?");
  const expire = db.prepare("DELETE FROM budgets WHERE until <= ?");
  const size = db.prepare("SELECT count(*) AS n FROM budgets");
  const write = db.prepare("INSERT INTO budgets(key,count,until) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count, until=excluded.until");
  let closed = false;

  // All rules are checked and committed together. Denials cannot consume any
  // other bucket. No logging of request data, raw IPs or session tokens.
  function consume(rules, now = Date.now()) {
    if (closed || !Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - 3600000 ||
        !Array.isArray(rules) || rules.length < 1 || rules.length > 4) return "unavailable";
    const keys = new Set();
    for (const rule of rules) {
      if (!rule || typeof rule.key !== "string" || !KEY.test(rule.key) || keys.has(rule.key) ||
          !Number.isSafeInteger(rule.max) || rule.max < 1 || rule.max > 100000 ||
          !Number.isSafeInteger(rule.cost) || rule.cost < 1 || rule.cost > rule.max ||
          !Number.isSafeInteger(rule.windowMs) || rule.windowMs < 1000 || rule.windowMs > 3600000)
        return "unavailable";
      keys.add(rule.key);
    }
    let active = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      active = true;
      expire.run(now);
      const changes = [];
      let newRows = 0;
      for (const rule of rules) {
        const current = read.get(rule.key);
        if (current && (!Number.isSafeInteger(current.count) || !Number.isSafeInteger(current.until) ||
            current.until > now + rule.windowMs || current.count < 0)) throw new Error("Invalid counter");
        if (!current) newRows++;
        const count = (current?.count ?? 0) + rule.cost;
        if (count > rule.max) {
          db.exec("ROLLBACK");
          active = false;
          return "limited";
        }
        changes.push([rule.key, count, current?.until ?? now + rule.windowMs]);
      }
      if (Number(size.get().n) + newRows > MAX_ROWS) {
        db.exec("ROLLBACK");
        active = false;
        return "unavailable";
      }
      for (const args of changes) write.run(...args);
      db.exec("COMMIT");
      active = false;
      return "allowed";
    } catch {
      if (active) {
        try { db.exec("ROLLBACK"); } catch { /* never fall back to memory */ }
      }
      return "unavailable";
    }
  }
  return {
    consume,
    close() {
      if (!closed) { closed = true; db.close(); }
    },
  };
}

// One shared public cost bucket plus a per-client/per-action bucket.
export function publicBudgetRules(client, action) {
  if (typeof client !== "string" || !/^[a-f0-9]{64}$/.test(client) ||
      (action !== "places" && action !== "quote")) return [];
  return [
    { key: "public:global", max: 60, cost: action === "quote" ? 3 : 1, windowMs: 60000 },
    { key: "public:" + action + ":" + client, max: action === "quote" ? 6 : 24, cost: 1, windowMs: 60000 },
  ];
}

// Preview identity must already be an HMAC digest of a verified session.
export function previewBudgetRules(action, sessionDigest) {
  if (action === "login") return [{ key: "preview:login:global", max: 5, cost: 1, windowMs: 300000 }];
  if ((action !== "search" && action !== "autocomplete") ||
      typeof sessionDigest !== "string" || !/^[a-f0-9]{64}$/.test(sessionDigest)) return [];
  const search = action === "search";
  const windowMs = search ? 3600000 : 60000;
  return [
    { key: "preview:" + action + ":global", max: search ? 100 : 80, cost: 1, windowMs },
    { key: "preview:" + action + ":" + sessionDigest, max: search ? 12 : 40, cost: 1, windowMs },
  ];
}

// Independent quota for Geoapify only. At most 80 per hour and 12 per minute,
// across processes and restarts. No user queries or identities in SQLite.
export function geocodeBudgetRules() {
  return [
    { key: "geocode:minute", max: 12, cost: 1, windowMs: 60000 },
    { key: "geocode:hour", max: 80, cost: 1, windowMs: 3600000 },
  ];
}

export function geocodeLookupBudgetRules() {
  return [{ key: "geocode:lookup", max: 40, cost: 1, windowMs: 60000 }];
}

export function getTransferBudgetRules() {
  return [
    {key:"gettransfer:minute",max:3,cost:1,windowMs:60000},
    {key:"gettransfer:hour",max:30,cost:1,windowMs:3600000},
  ];
}

export function intuiBudgetRules() {
  return [
    {key:"intui:minute",max:3,cost:1,windowMs:60000},
    {key:"intui:hour",max:30,cost:1,windowMs:3600000},
  ];
}
