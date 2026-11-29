import { useEffect, useState } from "react";
import { resolveBookingLink, type BookingLinkResolution } from "@/redirect/redirect";
import { TRANSFERISE_QUOTE_MAX_AGE_MS } from "@/providers/transferise/production";
import { CarFront, UsersRound, Luggage } from "lucide-react";
import { formatMoney } from "@/domain/money";
import type { TransferisePreviewOffer } from "@/providers/transferise/preview";

export function TransferisePreviewResults({
  offers,
  bookingUrl,
  environment = "sandbox",
  retrievedAt,
}: {
  offers: TransferisePreviewOffer[];
  bookingUrl: string | null;
  environment?: "sandbox" | "production";
  retrievedAt?: string;
}) {
  const production = environment === "production";
  const [resolution, setResolution] = useState<BookingLinkResolution | null>(null);
  useEffect(() => {
    if (!production) return;
    let active = true;
    const quotedAt = Date.parse(retrievedAt ?? "");
    setResolution(null);
    void resolveBookingLink({
      source: "transferise_live",
      providerId: "transferise",
      actionable: offers.length > 0,
      bookingUrl,
      quotedAt,
    }).then((result) => {
      if (active) setResolution(result);
    });
    const remaining = quotedAt + TRANSFERISE_QUOTE_MAX_AGE_MS - Date.now();
    const timer =
      Number.isFinite(remaining) && remaining > 0
        ? setTimeout(() => {
            if (active)
              setResolution({
                kind: "unavailable",
                reason: "Refresh prices to continue to Transferise.",
              });
          }, remaining)
        : undefined;
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [production, bookingUrl, retrievedAt, offers.length]);
  const link = production ? (resolution?.kind === "url" ? resolution.url : null) : bookingUrl;
  // Server validation guarantees a single requested currency; never rank across currencies.
  const sorted = [...offers].sort(
    (a, b) => a.price.minor - b.price.minor || a.name.localeCompare(b.name),
  );
  return (
    <div className="space-y-4">
      <h2 className="font-display text-xl font-extrabold">{sorted.length} vehicle options</h2>
      <div className="space-y-3">
        {sorted.map((offer) => (
          <article key={offer.id} className="rounded-xl border bg-card p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
                  <CarFront className="size-5" aria-hidden />
                </span>
                <div>
                  <h3 className="font-display font-bold">{offer.name}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <UsersRound className="size-4" aria-hidden /> Up to {offer.maxPassengers}{" "}
                    passengers
                    {offer.maxLuggage !== null && (
                      <>
                        <Luggage className="size-4" aria-hidden /> {offer.maxLuggage} bags
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="sm:text-right">
                <p className="font-display text-3xl font-extrabold tabular-nums">
                  {formatMoney(offer.price)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {offer.price.currency} · total per vehicle · one way
                </p>
              </div>
            </div>
          </article>
        ))}
      </div>
      {link ? (
        <div className="space-y-2 rounded-xl border bg-card p-4">
          <a
            href={link}
            onClick={(event) => {
              if (
                production &&
                Date.now() - Date.parse(retrievedAt ?? "") >= TRANSFERISE_QUOTE_MAX_AGE_MS
              ) {
                event.preventDefault();
                setResolution({
                  kind: "unavailable",
                  reason: "Refresh prices to continue to Transferise.",
                });
              }
            }}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
          >
            {production ? "Continue to Transferise" : "Open sandbox booking page"}
          </a>
          <p className="text-xs text-muted-foreground">
            {production
              ? "Choose your vehicle and complete the booking on Transferise. This link preserves the partner tracking returned by their API."
              : "Opens the route's test page on Transferise. Choose a vehicle there; this link does not reserve a selected vehicle. Attribution parameters are kept exactly as returned by the API."}
          </p>
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {production
            ? resolution?.kind === "unavailable"
              ? resolution.reason
              : "Checking the Transferise partner link…"
            : "No verified sandbox booking link was returned. Prices can be inspected, but checkout is disabled."}
        </p>
      )}
    </div>
  );
}
