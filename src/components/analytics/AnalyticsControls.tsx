import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  analyticsAvailable, publicAnalyticsPage, readAnalyticsConsent,
  saveAnalyticsConsent, syncAnalyticsPage, type AnalyticsConsent,
} from "@/lib/analytics";

export function AnalyticsControls() {
  const path = useRouterState({ select: state => state.location.pathname });
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<AnalyticsConsent | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!analyticsAvailable()) return;
    setChoice(readAnalyticsConsent());
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) syncAnalyticsPage(path);
  }, [ready, choice, path]);
  const measuredPage = publicAnalyticsPage(path);
  const legalPage = path === "/privacy-policy" || path === "/terms-of-use";
  if (!ready || (!measuredPage && !legalPage)) return null;
  function choose(value: AnalyticsConsent) {
    saveAnalyticsConsent(value);
    setChoice(value);
    setEditing(false);
    syncAnalyticsPage(path);
  }
  return (
    <>
      <div className="pb-5 text-center text-xs text-muted-foreground">
        <button type="button" className="underline underline-offset-2" onClick={() => setEditing(true)}>
          Cookie settings
        </button>
      </div>
      {((measuredPage && choice === null) || editing) && (
        <section aria-label="Analytics privacy preferences"
          className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-2xl rounded-xl border bg-card p-4 shadow-lg sm:p-5">
          <h2 className="font-display text-base font-bold">Your privacy choices</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            We use optional Google Analytics cookies to understand how our website is used.
            Analytics is off unless you accept. You can change your choice at any time in Cookie settings.
            Read our <a className="underline" href="/privacy-policy">Privacy Policy</a> and{" "}
            <a className="underline" href="https://policies.google.com/privacy"
              target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Google's privacy policy</a>.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border border-primary bg-card px-4 py-2 text-sm font-semibold text-primary"
              onClick={() => choose("denied")}>Reject analytics</button>
            <button type="button" className="rounded-lg border border-primary bg-card px-4 py-2 text-sm font-semibold text-primary"
              onClick={() => choose("granted")}>Accept analytics</button>
            {editing && (choice !== null || legalPage) && <button type="button" className="px-3 py-2 text-sm underline" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </section>
      )}
    </>
  );
}
