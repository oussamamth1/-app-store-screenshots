// Where the editor is running. Locally (the default) it reads and writes the
// project folder. Hosted (Vercel, or EDITOR_HOSTED=1) the disk is read-only,
// so the deck and uploads live in Vercel Blob and the editor needs a password.

/** True on Vercel or when EDITOR_HOSTED=1. */
export function isHosted(): boolean {
  return process.env.VERCEL === "1" || process.env.EDITOR_HOSTED === "1";
}

/** Hosted with a Blob store connected (Vercel injects BLOB_READ_WRITE_TOKEN). */
export function usesBlobStorage(): boolean {
  return isHosted() && !!process.env.BLOB_READ_WRITE_TOKEN;
}

/** Must match the Blob store's access setting. Private keeps uploads behind the editor password. */
export function blobAccess(): "public" | "private" {
  return process.env.BLOB_ACCESS === "public" ? "public" : "private";
}

export const BLOB_MISSING_ERROR =
  "No storage connected. In Vercel, open this project → Storage → Create → Blob, connect it, then redeploy.";
