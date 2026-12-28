import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, buildConnector, fetch } from "undici";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
// Teredo and 6to4 addresses carry an IPv4 address inside them
blocked.addSubnet("2001::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");

const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blocked.check(address, "ipv4");
    case 6:
      return globalIpv6.check(address, "ipv6") && !blocked.check(address, "ipv6");
    default:
      return false;
  }
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
      return callback(new Error(`${hostname} is not a public address`), "");
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

const connect = buildConnector({ lookup: publicLookup });

/**
 * The check runs when a connection opens, on the address that is connected to.
 * So it also covers redirects and a host name that changes its address.
 */
const publicOnly = new Agent({
  connect(options, callback) {
    // An address written in the URL is connected to without a lookup
    const host = options.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !isPublicAddress(host)) {
      return callback(new Error(`${host} is not a public address`), null);
    }
    connect(options, callback);
  },
});

/** Fetches a page that a user named. Returns null when it cannot be read. */
export async function fetchPublicText(url: string, timeout: number): Promise<string | null> {
  try {
    const response = await fetch(url, {
      dispatcher: publicOnly,
      signal: AbortSignal.timeout(timeout),
      headers: { "User-Agent": "VelaAI-Crawler/1.0 (+https://vela.mn)" },
    });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}
