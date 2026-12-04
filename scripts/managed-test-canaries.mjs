// Public, deliberately fake markers; NEVER populate these from real credentials.
export const fakeManagedSecrets = Object.freeze({
  TRANSFERISE_PRODUCTION_API_KEY:"tfx_fake_ci_leak_marker_live_83b21d",
  TRANSFERISE_SANDBOX_API_KEY:"tfx_test_fake_ci_leak_marker_28a96e",
  GETTRANSFER_SANDBOX_TOKEN:"fake_ci_leak_marker_gt_sandbox_91cfb3",
  GETTRANSFER_PRODUCTION_TOKEN:"fake_ci_leak_marker_gt_production_7da19b",
  INTUI_API_KEY:"fake_ci_leak_marker_intui_f78c1a",
  ALPS2ALPS_SANDBOX_API_KEY:"fake_ci_leak_marker_alps_key_96f3ed",
  ALPS2ALPS_SANDBOX_API_SECRET:"fake_ci_leak_marker_alps_secret_e19ad0",
  INTUI_PREVIEW_ACCESS_PASSWORD:"fake_ci_leak_marker_preview_password_c79bc0",
  INTUI_PREVIEW_SESSION_SECRET:"fake_ci_leak_marker_preview_session_40cd70",
  ARF_CLIENT_ID_SECRET:"a74e8bc9d0e13f6a".repeat(4),
});
