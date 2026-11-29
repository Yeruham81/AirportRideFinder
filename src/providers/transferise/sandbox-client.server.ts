/** Sandbox-only entry point. Live credentials are rejected before networking. */
export {
  searchTransferiseSandbox,
  searchTransferisePlacesSandbox,
  searchTransferiseSelectedSandbox,
  type TransferiseFailure,
  type TransferiseRequestDiagnostic,
  type TransferiseSandboxResult,
} from "./read-only-client.server";
