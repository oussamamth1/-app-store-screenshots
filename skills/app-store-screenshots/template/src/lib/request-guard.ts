import { isHosted } from "./hosting";

/** Disk writes require JSON, a loopback Host and the editor's own origin.
 * Headerless CLI requests to localhost remain supported. The dev server also
 * binds to localhost (package.json), so other machines cannot connect at all. */
export type GuardFailure = { error: string; status: number };

/**
 * Returns a failure to respond with, or null when the request is allowed.
 * Call at the top of every route handler that writes to disk.
 */
export function rejectCrossSiteWrite(req: Request): GuardFailure | null {
  // 1. Content-Type must be application/json. Not CORS-simple, so a
  //    cross-origin caller is forced into a preflight that fails.
  const contentType = req.headers.get("content-type") || "";
  if (contentType.toLowerCase().split(";")[0].trim() !== "application/json") {
    return { error: "Content-Type must be application/json", status: 415 };
  }

  // 2. The request must be addressed to this machine. A DNS-rebinding page
  //    controls both Host and Origin, so comparing them to each other is not
  //    enough: the hostname itself has to be loopback.
  //    Hosted deployments (see lib/hosting.ts) are protected by the editor
  //    password in src/proxy.ts instead, and keep the same-origin checks below.
  const host = req.headers.get("host");
  if (!isHosted() && (!host || !isLoopbackAuthority(host))) {
    return { error: "Writes are only accepted on localhost", status: 403 };
  }

  // 3. Another local app (including a different port) is a different origin.
  const origin = req.headers.get("origin");
  // Next can canonicalize req.url to localhost even when the browser used
  // 127.0.0.1 or a LAN address. Host is the browser's actual request authority.
  const target = new URL(req.url);
  target.host = req.headers.get("host") || target.host;
  if (origin && origin !== target.origin) {
    return { error: "Cross-origin write rejected", status: 403 };
  }

  // 4. Sec-Fetch-Site, when present, must not be cross-site.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return { error: "Cross-site write rejected", status: 403 };
  }

  return null;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True for `localhost`, `127.0.0.1` or `[::1]`, with or without a port.
 * The port is not pinned: Next picks the next free one when 3000 is taken. */
export function isLoopbackAuthority(authority: string): boolean {
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(`http://${authority}`).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Magic-byte sniff. Returns the real type, or null if it is neither. */
export function sniffImageType(bytes: Buffer): "image/png" | "image/jpeg" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}
