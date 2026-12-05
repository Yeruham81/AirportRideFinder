// Managed hosting launcher; keep the entry compatible with both Node's CLI
// and LiteSpeed lsnode.js, which loads it using synchronous require().
// Side-effect imports are evaluated in dependency order, so the managed
// policy marker is installed before Nitro is evaluated. No top-level await.
import "./hostinger-runtime.js";
import "./hostinger-dist/server/index.mjs";
