/** IP address helpers that run on Cloudflare Workers (no node:net there). */

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIPv4(ip: string) {
  return IPV4.test(ip);
}

export function isIPv6(ip: string) {
  if (!ip.includes(':') || ip.includes('%') || ip.includes('[') || ip.includes('/')) return false;
  try {
    // The URL parser validates IPv6 literals exactly.
    new URL(`http://[${ip}]/`);
    return true;
  } catch {
    return false;
  }
}

export function isIP(ip: string) {
  return isIPv4(ip) || isIPv6(ip);
}

export function expandIPv6(ip: string): string[] {
  const [head, tail] = ip.split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail !== '' ? tail.split(':') : [];
  // Embedded IPv4 at the end (e.g. ::ffff:1.2.3.4) — convert to two hextets.
  const last = (t.length ? t : h).at(-1);
  if (last && isIPv4(last)) {
    const parts = last.split('.').map(Number);
    const extra = [((parts[0]! << 8) | parts[1]!).toString(16), ((parts[2]! << 8) | parts[3]!).toString(16)];
    if (t.length) t.splice(-1, 1, ...extra);
    else h.splice(-1, 1, ...extra);
  }
  const missing = tail !== undefined ? 8 - h.length - t.length : 0;
  return [...h, ...Array(Math.max(missing, 0)).fill('0'), ...t].map((x) => x.toLowerCase().replace(/^0+(?=.)/, ''));
}

/** IPv4 written in IPv6 form (::ffff:1.2.3.4) is the IPv4 address — never a shared IPv6 /64. */
export function unmapIPv4(ip: string) {
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip.trim());
  return m ? m[1]! : ip.trim();
}

/** A visitor address in canonical form, or null when it is not an IP address. */
export function normaliseIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ip = unmapIPv4(raw.trim());
  return isIP(ip) ? ip : null;
}

/** IPv4 → the address; IPv6 → its /64 prefix (one household / café connection). */
export function networkKey(raw: string): { value: string; family: 'ipv4' | 'ipv6' } | null {
  const ip = unmapIPv4(raw);
  if (isIPv4(ip)) return { value: ip, family: 'ipv4' };
  if (ip === '::1') return { value: '::1', family: 'ipv6' };
  if (isIPv6(ip)) return { value: `${expandIPv6(ip).slice(0, 4).join(':')}::/64`, family: 'ipv6' };
  return null;
}

export function isLoopbackOrPrivate(raw: string) {
  const ip = unmapIPv4(raw);
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);
}

/** "a.b.c.d" → "a.b.c" (the /24 range). */
export function ipv4RangeOf(value: string) {
  return value.split('.').slice(0, 3).join('.');
}

/** Whether a visitor's network key matches a stored café network. */
export function sameNetwork(stored: string, visitor: { value: string; family: 'ipv4' | 'ipv6' }, ipv4Range = false) {
  if (stored === visitor.value) return true;
  return ipv4Range && visitor.family === 'ipv4' && isIPv4(stored) && ipv4RangeOf(stored) === ipv4RangeOf(visitor.value);
}
