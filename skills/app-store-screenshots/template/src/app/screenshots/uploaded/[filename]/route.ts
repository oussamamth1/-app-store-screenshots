import { ownerPrefix } from "@/lib/accounts";
import { serveAsset } from "@/lib/asset-files";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ filename: string }> }) {
  const { filename } = await context.params;
  const owner = await ownerPrefix();
  if (owner.response) return owner.response;
  return serveAsset("image", filename, owner.prefix);
}
