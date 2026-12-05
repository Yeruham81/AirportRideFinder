import type { ReactNode } from "react";

export const legalLinkClass = "text-primary underline underline-offset-2";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-sm leading-relaxed text-foreground sm:px-6 sm:py-14 sm:text-base">
      <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{title}</h1>
      {/* Draft only: replace with verified operator details and effective date before release. */}
      <p className="mt-3 rounded-lg border p-3 text-sm text-muted-foreground">
        Draft for review. Operator identity, contact details and effective date must be confirmed before publication.
      </p>
      <div className="mt-7 space-y-7">{children}</div>
    </article>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}
