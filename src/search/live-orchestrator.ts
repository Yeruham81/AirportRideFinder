import type { LiveSearchRequest, LiveSearchResponse, LiveProviderResult } from "@/domain/live";
import type { LiveAdapter } from "@/providers/live-registry";

/** Independent providers: one error or timeout never discards other live offers. */
export async function searchLiveTransfers(
  request: LiveSearchRequest,
  adapters: readonly LiveAdapter[],
  timeoutMs = 30_000,
): Promise<LiveSearchResponse> {
  const results = await Promise.all(
    adapters.map(async (adapter): Promise<LiveProviderResult> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const controller = new AbortController();
      try {
        return await Promise.race([
          adapter.search(request, { searchRef: crypto.randomUUID(), signal: controller.signal }),
          new Promise<LiveProviderResult>((resolve) => {
            timer = setTimeout(() => {
              controller.abort();
              resolve({
                providerId: adapter.provider.id as LiveProviderResult["providerId"],
                status: "timeout",
                offers: [],
              });
            }, timeoutMs);
          }),
        ]);
      } catch {
        return {
          providerId: adapter.provider.id as LiveProviderResult["providerId"],
          status: "error",
          offers: [],
          code: "unavailable",
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return { request, results };
}
