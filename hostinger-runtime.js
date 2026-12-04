// Evaluated synchronously before Nitro by the managed launcher.
// A misconfigured environment cannot disable staging isolation.
process.env.ARF_MANAGED_NODE = "true";
