// Optional user accounts (Clerk). When both Clerk keys are set, every visitor
// signs up / signs in, and each user gets their own deck and uploads under
// `users/<userId>/` in storage. Without the keys the editor is single-user,
// exactly as before (local folder, or one shared deck behind EDITOR_PASSWORD).
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export function accountsEnabled(): boolean {
  return !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;
}

const USER_ID = /^[A-Za-z0-9_-]{1,128}$/;

async function signedInUserId(): Promise<string | null> {
  const { auth } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  return userId && USER_ID.test(userId) ? userId : null;
}

/** Storage folder for this request: "" without accounts, `users/<id>/` when
 * signed in, or a 401 response to return when accounts are on and nobody is. */
export async function ownerPrefix(): Promise<{ prefix: string; response?: never } | { prefix?: never; response: NextResponse }> {
  if (!accountsEnabled()) return { prefix: "" };
  const userId = await signedInUserId();
  if (!userId) {
    return { response: NextResponse.json({ ok: false, error: "Sign in to use the editor" }, { status: 401 }) };
  }
  return { prefix: `users/${userId}/` };
}

/** Opaque per-user suffix for the browser's localStorage cache, so two
 * accounts on one browser never paint each other's deck. */
export async function ownerCacheKey(): Promise<string> {
  if (!accountsEnabled()) return "";
  const userId = await signedInUserId();
  return userId ? createHash("sha256").update(userId).digest("hex").slice(0, 16) : "";
}
