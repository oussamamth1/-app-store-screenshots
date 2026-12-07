// Server side of uploaded assets: storing them (public/ locally, Vercel Blob
// when hosted) and serving them from the same URLs in both cases.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { readStored, writeStored } from "./file-store";
import { isHosted } from "./hosting";
import { ASSET_FILENAME, UPLOADED_ASSETS, assetUrl, type AssetKind } from "./uploaded-assets";

/** Store `bytes` under a content-hash name and return its public URL. */
/** `prefix` is the signed-in user's storage folder ("" without accounts). */
export async function saveAsset(kind: AssetKind, bytes: Buffer, ext: string, prefix = ""): Promise<string> {
  const { dir, types } = UPLOADED_ASSETS[kind];
  const filename = `${createHash("sha1").update(bytes).digest("hex").slice(0, 16)}.${ext}`;
  // A concurrent upload/GET must never see a partially written asset.
  await writeStored(`${dir}/${filename}`, "public", bytes, (types as Record<string, string>)[ext] || "application/octet-stream", prefix);
  return assetUrl(kind, filename);
}

/** Next's production public-file index excludes uploads created after startup, so they are served here. */
export async function serveAsset(kind: AssetKind, filename: string, prefix = "") {
  const { dir, types } = UPLOADED_ASSETS[kind];
  const match = ASSET_FILENAME.exec(filename);
  if (!match || !Object.hasOwn(types, match[1])) return new NextResponse(null, { status: 404 });
  return servePublicFile(path.posix.join(dir, filename), types[match[1]], true, prefix);
}

/** A file under public/, served with immutable caching (its URL changes when
 * its content does). `uploaded` files are read from Blob first when hosted. */
export async function servePublicFile(relativePath: string, contentType: string, uploaded = false, prefix = "") {
  try {
    const bytes = uploaded
      ? await readStored(relativePath, "public", prefix)
      : await fs.readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", relativePath)).catch((e: NodeJS.ErrnoException) => {
          if (e.code === "ENOENT") return null;
          throw e;
        });
    if (!bytes) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(bytes), { headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.length),
      // Hosted uploads sit behind the editor password: keep them out of shared caches.
      "Cache-Control": `${isHosted() ? "private" : "public"}, max-age=31536000, immutable`,
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return NextResponse.json({ ok: false, error: "Asset could not be read" }, { status: 500 });
  }
}
