export function SiteFooter() {
  return (
    <footer className="mt-12 border-t py-7">
      <div className="mx-auto max-w-7xl space-y-2 px-4 text-center text-xs leading-relaxed text-muted-foreground sm:px-6">
        <p>Your transfer provider handles bookings, payments and support.</p>
        <p>We may earn a commission when you book through our links.</p>
        <nav aria-label="Legal information" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <a href="/privacy-policy" className="underline underline-offset-2">Privacy Policy</a>
          <a href="/terms-of-use" className="underline underline-offset-2">Terms of Use</a>
        </nav>
        <p>AirportRideFinder</p>
      </div>
    </footer>
  );
}
