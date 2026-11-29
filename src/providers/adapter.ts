import type {
  NormalizedLocation,
  ProviderSearchResult,
  TransferProvider,
  TransferSearchRequest,
} from "@/domain/types";

export interface AdapterContext {
  /** Stable reference tying offers to this search. */
  searchRef: string;
  /** Abort signal for timeouts / cancellation. */
  signal?: AbortSignal;
}

/**
 * Contract every provider integration implements, mock or live. Live adapters
 * keep secret-bearing transports server-side. Keyless public transports may
 * run in the browser while using the same comparison contract.
 */
export interface ProviderAdapter<
  Location = NormalizedLocation,
  Request = TransferSearchRequest,
  Result = ProviderSearchResult,
> {
  readonly provider: TransferProvider;
  /** Translate our location to the provider's own identifier (null = unsupported). */
  mapLocation(location: Location): string | null;
  /** Return normalized offers. "no_offers" is a successful, empty reply. */
  search(request: Request, ctx: AdapterContext): Promise<Result>;
}

export class ProviderError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
