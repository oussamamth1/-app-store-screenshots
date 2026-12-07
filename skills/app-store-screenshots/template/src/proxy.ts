import { NextResponse, type NextRequest } from "next/server";
import { isHosted } from "@/lib/hosting";

// A hosted editor can overwrite the deck and store uploads, so it is never
// served without a password. Locally (127.0.0.1 only) nothing changes.
// Set EDITOR_PASSWORD in the Vercel project; the browser asks for it once
// (any username). EDITOR_PASSWORD also works locally if you want it.

function safeEqual(a: string, b: string): boolean {
  // Compare every character so the response time doesn't leak the match length.
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function suppliedPassword(req: NextRequest): string | null {
  const header = req.headers.get("authorization") || "";
  const [scheme, encoded] = header.split(" ");
  if (scheme?.toLowerCase() !== "basic" || !encoded) return null;
  try {
    const decoded = atob(encoded);
    const colon = decoded.indexOf(":");
    return colon === -1 ? null : decoded.slice(colon + 1);
  } catch {
    return null;
  }
}

export function proxy(req: NextRequest) {
  const password = process.env.EDITOR_PASSWORD;
  if (!password) {
    if (!isHosted()) return NextResponse.next();
    return new NextResponse(
      "This screenshot editor is locked: set an EDITOR_PASSWORD environment variable in your Vercel project, then redeploy.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } },
    );
  }
  const supplied = suppliedPassword(req);
  if (supplied !== null && safeEqual(supplied, password)) return NextResponse.next();
  return new NextResponse("Password required", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="Screenshot editor", charset="UTF-8"',
      "Cache-Control": "no-store",
    },
  });
}

export const config = {
  // Everything, including uploads and API routes; only Next's own build assets are skipped.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
