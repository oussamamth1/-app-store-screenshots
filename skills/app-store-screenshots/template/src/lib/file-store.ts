// Server-only storage for the project file and uploaded assets: the project
// folder locally, Vercel Blob when hosted. Paths are relative ("app-store-
// screenshots.json", "screenshots/uploaded/<hash>.png") in both backends.
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { BLOB_MISSING_ERROR, blobCredentials, configuredBlobAccess, isHosted, usesBlobStorage } from "./hosting";

async function blob() {
  return import("@vercel/blob");
}

type Access = "public" | "private";

// A store is either public or private, and calls must say which. Unless
// BLOB_ACCESS pins it, try private first and remember whichever works.
let learnedAccess: Access | null = null;

function accessOrder(): Access[] {
  const pinned = configuredBlobAccess() || learnedAccess;
  return pinned ? [pinned] : ["private", "public"];
}

// Asking a public store for a private file (or the reverse) fails with an
// access error, a 401/403, or a host that doesn't resolve; all mean "try the other".
function isAccessMismatch(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const text = `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}`;
  return /(access|public|private|forbidden|unauthori[sz]ed|\b40[13]\b|fetch failed|ENOTFOUND)/i.test(text);
}

/** Public blobs are served through a CDN that caches them for a minute. A
 * unique query string reads the latest copy, so a save is visible to the
 * next load (and to the next save's revision check). */
function freshPublicUrl(pathname: string, credentials: { token: string } | { storeId: string }): string {
  const raw = "storeId" in credentials ? credentials.storeId : credentials.token.split("_")[3] || "";
  const storeId = raw.replace(/^store_/, "").toLowerCase();
  if (!storeId) return pathname;
  const encoded = pathname.split("/").map(encodeURIComponent).join("/");
  return `https://${storeId}.public.blob.vercel-storage.com/${encoded}?v=${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
}

/** Token or store id, passed explicitly so prefixed variable names work too. */
function credentialOptions() {
  const credentials = blobCredentials();
  if (!credentials) throw new Error(BLOB_MISSING_ERROR);
  return credentials;
}

// Not traced: the files these routes read are listed in next.config.mjs
// (outputFileTracingIncludes), so the whole project isn't bundled into them.
function localPath(relative: string, base: "root" | "public") {
  return base === "public"
    ? path.join(/*turbopackIgnore: true*/ process.cwd(), "public", relative)
    : path.join(/*turbopackIgnore: true*/ process.cwd(), relative);
}

async function readLocal(file: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Reads a stored file, or null when it doesn't exist. `prefix` is the
 * signed-in user's folder ("" without accounts). Reads fall back to the
 * deployed, unprefixed copy, so a deck committed to the repo is every new
 * user's starting point. */
export async function readStored(relative: string, base: "root" | "public", prefix = ""): Promise<Buffer | null> {
  if (usesBlobStorage()) {
    const { get } = await blob();
    const order = accessOrder();
    for (const access of order) {
      // useCache:false reads origin storage: a save is visible to the next load immediately.
      const credentials = credentialOptions();
      const target = access === "public" ? freshPublicUrl(prefix + relative, credentials) : prefix + relative;
      const result = await get(target, { access, useCache: false, ...credentials }).catch((e: unknown) => {
        if (e instanceof Error && /not.?found|does not exist/i.test(e.name + e.message)) return null;
        if (order.length > 1 && isAccessMismatch(e)) return null;
        throw e;
      });
      if (result?.statusCode === 200 && result.stream) {
        if (order.length > 1) learnedAccess = access;
        return Buffer.from(await new Response(result.stream).arrayBuffer());
      }
    }
  }
  return (prefix ? await readLocal(localPath(prefix + relative, base)) : null) ?? readLocal(localPath(relative, base));
}

/** Writes a file atomically: readers see the previous complete file or the new one. */
export async function writeStored(
  relative: string,
  base: "root" | "public",
  bytes: Buffer | string,
  contentType: string,
  prefix = "",
): Promise<void> {
  relative = prefix + relative;
  if (isHosted()) {
    if (!usesBlobStorage()) throw new Error(BLOB_MISSING_ERROR);
    const { put } = await blob();
    const order = accessOrder();
    for (const [index, access] of order.entries()) {
      try {
        await put(relative, bytes, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType,
          cacheControlMaxAge: 60,
          ...credentialOptions(),
        });
        learnedAccess = access;
        return;
      } catch (e) {
        if (index === order.length - 1 || !isAccessMismatch(e)) throw e;
      }
    }
    return;
  }
  const file = localPath(relative, base);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, bytes);
    try {
      await fs.rename(temporary, file);
    } catch (e) {
      // Windows refuses to rename onto a file another identical upload just
      // created or still has open (EPERM/EACCES/EBUSY). Asset names are content
      // hashes, so an existing file with the same bytes is the same asset.
      const code = (e as NodeJS.ErrnoException).code;
      if (!(code && ["EPERM", "EACCES", "EBUSY", "EEXIST"].includes(code) && (await sameBytes(file, bytes)))) throw e;
    }
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}

async function sameBytes(file: string, bytes: Buffer | string): Promise<boolean> {
  const expected = typeof bytes === "string" ? Buffer.from(bytes) : bytes;
  // The winning writer may still be mid-rename; give it a moment.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return (await fs.readFile(file)).equals(expected);
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  return false;
}
