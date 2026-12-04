// Managed hosting launcher, deliberately not named server.js (Nitro auto-discovers that name).
// Mark the runtime before any bundled modules are evaluated. A misconfigured
// environment cannot accidentally bypass the managed-host safety policy.
process.env.ARF_MANAGED_NODE = "true";
await import("./hostinger-dist/server/index.mjs");
