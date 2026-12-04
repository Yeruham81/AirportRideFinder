import { isManagedHosting } from "./managed-hosting-policy.server";

// Temporary staging-only diagnostic. Never use these observations as an
// authenticated client identity. No actual addresses or token are returned.
export const IP_DIAGNOSTIC_PATH = "/__arf-ip-diagnostic";
const SPOOF_FIRST = "198.51.100.77";
const SPOOF_LAST = "203.0.113.88";
const HEADER_NAMES = [
  "x-forwarded-for", "x-real-ip", "cf-connecting-ip", "true-client-ip",
  "x-client-ip", "x-litespeed-client-ip", "forwarded",
] as const;
type NativeRequest = Request & {
  ip?: string;
  runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } };
};

function normalizeIp(value: string | undefined): string | null {
  if (!value || value.length > 100) return null;
  let ip = value.trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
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

function scope(ip: string | null): string {
  if (!ip) return "missing_or_invalid";
  if (ip === "::1" || ip.startsWith("127.")) return "loopback";
  if (ip.startsWith("10.") || ip.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip) ||
      /^(?:fc|fd|fe[89ab])/.test(ip)) return "private_or_link_local";
  return "other";
}

function describe(raw: (string | undefined)[], expected: string) {
  const values = raw.map(normalizeIp);
  const positions = (target: string) =>
    values.flatMap((value, i) => value === target ? [i + 1] : []);
  return {
    count: values.length,
    invalid: values.filter((v) => v === null).length,
    scopes: values.map(scope),
    expectedPositions: positions(expected),
    spoofFirstPositions: positions(SPOOF_FIRST),
    spoofLastPositions: positions(SPOOF_LAST),
  };
}

function entries(name: typeof HEADER_NAMES[number], value: string | null): string[] {
  if (!value) return [];
  // Bound the amount of work; never reflect untrusted input into the response.
  if (value.length > 4096) return ["invalid"];
  const parts = value.split(",").slice(0, 32);
  if (name !== "forwarded") return parts;
  return parts.map((part) => {
    const field = part.split(";").find((p) => /^\s*for\s*=/i.test(p));
    const raw = field?.replace(/^\s*for\s*=\s*/i, "").trim().replace(/^"|"$/g, "") ?? "";
    // RFC 7239 can include a port after a bracketed IPv6 or IPv4 address.
    return raw.replace(/^(\[[0-9a-f:.]+\]):\d+$/i, "$1").replace(/^((?:\d{1,3}\.){3}\d{1,3}):\d+$/, "$1");
  });
}

function matchesToken(header: string | null, token: string | undefined): boolean {
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !header ||
      !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  const supplied = header.slice(7);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= token.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}

export function hostingerIpDiagnostic(request: Request): Response {
  // Hide the endpoint on the old runtime, when not configured, or on bad auth.
  if (!isManagedHosting() || request.method !== "POST" ||
      !matchesToken(request.headers.get("authorization"), process.env["ARF_IP_DIAGNOSTIC_TOKEN"])) {
    return new Response("Not found", { status: 404 });
  }
  const expected = normalizeIp(request.headers.get("x-arf-expected-ip") ?? undefined);
  if (!expected) return new Response("Expected IP missing or invalid", { status: 400 });
  const native = request as NativeRequest;
  const socket = native.runtime?.node?.req?.socket?.remoteAddress;
  const report = {
    socket: describe(socket ? [socket] : [], expected),
    runtimeIp: describe(native.ip ? [native.ip] : [], expected),
    headers: Object.fromEntries(HEADER_NAMES.map((name) =>
      [name, describe(entries(name, request.headers.get(name)), expected)])),
  };
  return Response.json(report);
}
