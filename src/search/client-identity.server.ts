import { isManagedHosting } from "./managed-hosting-policy.server";

// Hostinger confirmed proxy-only public ingress, and staging tests observed
// X-Real-IP overwrite. Treat it as a network budget key, not user identity.
// Only the tested staging hostname is approved here; revalidate CDN routing
// and header behavior on the production domain before enabling suppliers.
const VERIFIED_HOSTINGER_HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
function verifiedStagingIngress(request: Request): boolean {
  try { return new URL(request.url).hostname === VERIFIED_HOSTINGER_HOST; }
  catch { return false; }
}

type NativeRequest = Request & {
  runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } };
};

/** Strict single IP literal; never accept lists, ports, zone IDs or hostnames. */
export function normalizeClientIp(value: string | null | undefined): string | null {
  if (!value || value.length > 100) return null;
  const ip = value.trim().toLowerCase();
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    const parts = ip.split(".");
    if (parts.some((p) => Number(p) > 255 || String(Number(p)) !== p)) return null;
    return ip;
  }
  if (!ip.includes(":") || !/^[0-9a-f:.]+$/.test(ip)) return null;
  try {
    const canonical = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
    const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical);
    if (mapped) {
      const hi = parseInt(mapped[1]!, 16), lo = parseInt(mapped[2]!, 16);
      return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
    }
    return canonical;
  } catch {
    return null;
  }
}

/** Reject local/unspecified/private/reserved addresses as external identities. */
function externalIp(ip: string | null): string | null {
  if (!ip) return null;
  if (!ip.includes(":")) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))) return null;
    return ip;
  }
  // Current IPv6 global-unicast allocation (2000::/3).
  return /^[23][0-9a-f]{3}:/.test(ip) ? ip : null;
}

export function resolveClientIp(
  request: Request,
  managed: boolean,
  ingressVerified = false,
): string | null {
  if (!managed) {
    // Preserve the existing Cloudflare/Lovable header contract; no fallback
    // to attacker-controlled forwarding headers. Its ingress is separate.
    return externalIp(normalizeClientIp(request.headers.get("cf-connecting-ip")));
  }
  if (!ingressVerified) return null;
  const peer = normalizeClientIp((request as NativeRequest).runtime?.node?.req?.socket?.remoteAddress);
  if (peer !== "127.0.0.1" && peer !== "::1") return null;
  // Only the single overwritten header observed in both network tests.
  // Never infer a trusted peer from request.ip or X-Forwarded-For.
  return externalIp(normalizeClientIp(request.headers.get("x-real-ip")));
}

const encode = (value: string) => new TextEncoder().encode(value);
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");

export async function clientBudgetKey(
  request: Request,
  managed = isManagedHosting(),
  ingressVerified = managed && verifiedStagingIngress(request),
  secret = process.env["ARF_CLIENT_ID_SECRET"],
): Promise<string | null> {
  const ip = resolveClientIp(request, managed, ingressVerified);
  if (!ip) return null;
  if (secret && /^[a-f0-9]{64}$/.test(secret)) {
    const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await crypto.subtle.sign("HMAC", key, encode("arf:client:v1:" + ip)));
  }
  // Managed hosting never falls back to a bare hash. The old runtime can
  // retain its existing SHA-256 budget scheme until its secret is configured.
  if (managed || secret) return null;
  return hex(await crypto.subtle.digest("SHA-256", encode(ip)));
}
