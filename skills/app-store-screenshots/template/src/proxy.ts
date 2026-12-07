import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isHosted } from "@/lib/hosting";

// A hosted editor can overwrite the deck and store uploads, so it is never
// served to anonymous visitors. Two ways to lock it:
// - Accounts (Clerk keys set): visitors sign up / sign in, each user gets
//   their own deck. Signed-out page visits go to Clerk's sign-in page.
// - EDITOR_PASSWORD: one shared password and deck (browser login box, any
//   username). Also works locally if you want it.
// Locally (127.0.0.1 only) with neither, nothing changes.

// The sign-in/up pages live in the app (src/app/sign-in, src/app/sign-up),
// so they work whether or not NEXT_PUBLIC_CLERK_SIGN_IN_URL is set.
const isAuthPage = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)"]);
const accounts = clerkMiddleware(
  async (auth, req) => {
    if (!isAuthPage(req)) await auth.protect();
  },
  { signInUrl: "/sign-in", signUpUrl: "/sign-up" },
);

function accountsEnabled() {
  return !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;
}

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

export function proxy(req: NextRequest, event: NextFetchEvent) {
  if (accountsEnabled()) return accounts(req, event);
  const password = process.env.EDITOR_PASSWORD;
  if (!password) {
    if (!isHosted()) return NextResponse.next();
    return new NextResponse(
      "This screenshot editor is locked: connect Clerk (accounts) or set an EDITOR_PASSWORD environment variable in your Vercel project, then redeploy.",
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
  // Everything, including uploads and API routes; only Next's own build assets
  // are skipped. /__clerk is Clerk's proxy path, which must reach Clerk.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)", "/(api|trpc)(.*)", "/__clerk/(.*)"],
};
