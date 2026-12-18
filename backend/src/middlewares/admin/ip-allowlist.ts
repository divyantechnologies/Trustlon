import { isIP } from 'node:net';

/** "::ffff:10.0.0.1" → "10.0.0.1". */
export function normaliseIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

const LOOPBACK = new Set(['127.0.0.1', '::1']);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255))
    return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/** True when the address matches one entry: an exact IP, or an IPv4 range like 203.0.113.0/24. */
export function ipMatches(ip: string, entry: string): boolean {
  const [base, bitsText] = entry.split('/');
  if (bitsText === undefined) return normaliseIp(ip).toLowerCase() === base.toLowerCase();
  const address = ipv4ToInt(normaliseIp(ip));
  const network = ipv4ToInt(base);
  const bits = Number(bitsText);
  if (address === null || network === null || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (address & mask) === (network & mask);
}

/** The machine running the API can always reach it, so an allowlist can't lock everyone out. */
export function ipAllowed(ip: string | undefined, allowlist: string[]): boolean {
  const address = normaliseIp(ip);
  if (LOOPBACK.has(address)) return true;
  return allowlist.some((entry) => ipMatches(address, entry));
}
