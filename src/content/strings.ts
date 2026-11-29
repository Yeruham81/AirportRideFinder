/** User-facing copy kept in one place for later translation. */
export const COPY = {
  brandTagline: "Compare airport transfer prices worldwide",
  demoDisclaimer:
    "Sample prices and provider information are for demonstration purposes only. No live bookings are available in this preview.",
  demoFictional:
    "SkyShuttle, AeroRide, TransferNest and BlueTerminal are fictional provider names. Prices, vehicle capacities and terms are sample data.",
  samplePriceNote: "Sample prices for this route — not checked for your selected date and time.",
  bookingElsewhere: "Book on provider's site",
  heroEyebrow: "Independent transfer comparison",
  heroTitle: "Compare Airport Transfer Prices Worldwide",
  heroSubtitle:
    "Compare prices from multiple providers and book directly with your chosen provider.",
} as const;

/** Public copy has no dependency on the legacy sample-data messages. */
export const LIVE_COPY = {
  brandTagline: "Compare airport transfer prices worldwide",
  heroEyebrow: "Independent transfer comparison",
  heroTitle: "Compare Airport Transfer Prices Worldwide",
  heroSubtitle: "Search available providers and book directly with the one you choose.",
} as const;
