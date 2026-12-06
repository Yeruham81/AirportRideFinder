import type { ReactNode } from "react";
export function SiteFooter({children}:{children?:ReactNode}) {
  return (
    <footer className="mt-12 border-t py-7">
      <div className="mx-auto max-w-7xl space-y-2 px-4 text-center text-xs leading-relaxed text-muted-foreground sm:px-6">
        <p className="font-semibold text-foreground">AirportRideFinder</p>
        <p>Bookings, payments and support are handled by your transfer provider.</p>
        <p>We may earn a commission through affiliate links.</p>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <a href="mailto:contact@airportridefinder.com" className="underline underline-offset-2">Contact us</a>
          {children}
        </div>
      </div>
    </footer>
  );
}
