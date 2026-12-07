// Server-only storage for the project file and uploaded assets: the project
// folder locally, Vercel Blob when hosted. Paths are relative ("app-store-
// screenshots.json", "screenshots/uploaded/<hash>.png") in both backends.
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { BLOB_MISSING_ERROR, blobAccess, isHosted, usesBlobStorage } from "./hosting";

async function blob() {
  return import("@vercel/blob");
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

/** Reads a stored file, or null when it doesn't exist. Hosted reads fall back
 * to the deployed copy, so a deck committed to the repo is the starting point. */
export async function readStored(relative: string, base: "root" | "public"): Promise<Buffer | null> {
  if (usesBlobStorage()) {
    const { get } = await blob();
    // useCache:false reads origin storage: a save is visible to the next load immediately.
    const result = await get(relative, { access: blobAccess(), useCache: false }).catch((e: unknown) => {
      if (e instanceof Error && /not.?found/i.test(e.name + e.message)) return null;
      throw e;
    });
    if (result?.statusCode === 200 && result.stream) {
      return Buffer.from(await new Response(result.stream).arrayBuffer());
    }
  }
  return readLocal(localPath(relative, base));
}

/** Writes a file atomically: readers see the previous complete file or the new one. */
export async function writeStored(
  relative: string,
  base: "root" | "public",
  bytes: Buffer | string,
  contentType: string,
): Promise<void> {
  if (isHosted()) {
    if (!usesBlobStorage()) throw new Error(BLOB_MISSING_ERROR);
    const { put } = await blob();
    await put(relative, bytes, {
      access: blobAccess(),
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      cacheControlMaxAge: 60,
    });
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
