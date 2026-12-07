// Where the editor is running. Locally (the default) it reads and writes the
// project folder. Hosted (Vercel, or EDITOR_HOSTED=1) the disk is read-only,
// so the deck and uploads live in Vercel Blob and the editor needs a password.

/** True on Vercel or when EDITOR_HOSTED=1. */
export function isHosted(): boolean {
  return process.env.VERCEL === "1" || process.env.EDITOR_HOSTED === "1";
}

export type BlobCredentials = { token: string } | { storeId: string };

/**
 * Blob credentials from the environment. Vercel connects a store either with a
 * read-write token (`BLOB_READ_WRITE_TOKEN`) or, for newer stores, a store id
 * (`BLOB_STORE_ID`) used with the project's automatic OIDC login. Both can carry
 * a custom prefix chosen when connecting the store (e.g. `MYAPP_STORE_ID`), so
 * any variable with that suffix and a value of the right shape counts.
 */
export function blobCredentials(): BlobCredentials | null {
  const env = process.env;
  const find = (exact: string, suffix: string, valuePrefix: string) => {
    if (env[exact]?.trim()) return env[exact]!.trim();
    for (const [name, value] of Object.entries(env)) {
      if (name.endsWith(suffix) && value?.trim().startsWith(valuePrefix)) return value.trim();
    }
    return null;
  };
  const token = find("BLOB_READ_WRITE_TOKEN", "_READ_WRITE_TOKEN", "vercel_blob_rw_");
  if (token) return { token };
  const storeId = find("BLOB_STORE_ID", "_STORE_ID", "store_");
  if (storeId) return { storeId };
  return null;
}

/** Hosted with a Blob store connected. */
export function usesBlobStorage(): boolean {
  return isHosted() && blobCredentials() !== null;
}

/** `BLOB_ACCESS=public|private` pins the access mode; otherwise it is detected. */
export function configuredBlobAccess(): "public" | "private" | null {
  const value = process.env.BLOB_ACCESS?.trim().toLowerCase();
  return value === "public" || value === "private" ? value : null;
}

export const BLOB_MISSING_ERROR =
  "No storage connected. In Vercel, open this project → Storage → Create → Blob, connect it, then redeploy.";
