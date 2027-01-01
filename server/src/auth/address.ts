import type { IncomingMessage } from "node:http";
import { isIP, isIPv6 } from "node:net";

/** Addresses inside a host or its network: proxies, never a visitor. */
const INTERNAL = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;

const clean = (raw: string | undefined): string | undefined => {
  const ip = (raw ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "");
  return isIP(ip) ? ip : undefined;
};

/** One IPv6 customer has a whole /64 to pick addresses from: they count as one. */
function network(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const [head, tail] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split("::"); // the canonical spelling
  const groups = head ? head.split(":") : [];
  const rest = tail ? tail.split(":") : [];
  while (tail !== undefined && groups.length + rest.length < 8) groups.push("0");
  return `${[...groups, ...rest].slice(0, 4).join(":")}::/64`;
}

/**
 * Who a request comes from, for counting tries. Headers are only read on Render (it sets RENDER), where every request
 * passes Cloudflare and Render's proxy: Cloudflare overwrites CF-Connecting-IP, and proxies append to X-Forwarded-For,
 * so only its right end is theirs (the left end is whatever the visitor sent). Elsewhere anyone could write both.
 */
export function clientAddress(req: Pick<IncomingMessage, "headers" | "socket">, behindRender = !!process.env.RENDER): string {
  const socket = clean(req.socket.remoteAddress);
  let ip: string | undefined;
  if (behindRender) {
    const cloudflare = req.headers["cf-connecting-ip"];
    ip = clean(Array.isArray(cloudflare) ? cloudflare.at(-1) : cloudflare);
    const hops = [req.headers["x-forwarded-for"] ?? []].flat().join(",").split(",");
    ip ??= hops.reverse().map(clean).find((hop) => hop && !INTERNAL.test(hop));
  }
  ip ??= socket;
  return ip ? network(ip) : "unknown";
}
